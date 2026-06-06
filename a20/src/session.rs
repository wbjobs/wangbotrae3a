use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use anyhow::Result;
use chrono::Utc;
use rand::prelude::*;
use rand_pcg::Pcg64;


use crate::types::{
    Message, MessageResult, MessageSequence, MultiTargetSession, MutationType,
    ProtocolStateMachine, RecordedSession, SessionFuzzerConfig, SessionResult,
    SessionMutationStrategy, TargetConfig,
};
use crate::coverage::CoverageEngine;
use crate::mutator::Mutator;

#[derive(Debug, Clone)]
pub struct SessionManager {
    sessions: Vec<MessageSequence>,
    recorded_sessions: Vec<RecordedSession>,
    protocol_state_machine: Option<ProtocolStateMachine>,
    config: SessionFuzzerConfig,
    rng: Pcg64,
    recorded_sessions_dir: PathBuf,
}

impl SessionManager {
    pub fn new(output_dir: PathBuf, seed: u64) -> Self {
        let recorded_sessions_dir = output_dir.join("recorded_sessions");
        fs::create_dir_all(&recorded_sessions_dir).ok();

        Self {
            sessions: Vec::new(),
            recorded_sessions: Vec::new(),
            protocol_state_machine: None,
            config: SessionFuzzerConfig::default(),
            rng: Pcg64::seed_from_u64(seed),
            recorded_sessions_dir,
        }
    }

    pub fn add_session(&mut self, session: MessageSequence) {
        self.sessions.push(session);
    }

    pub fn add_recorded_session(&mut self, session: RecordedSession) {
        self.save_recorded_session(&session).ok();
        self.recorded_sessions.push(session);
    }

    pub fn set_protocol_state_machine(&mut self, psm: ProtocolStateMachine) {
        self.protocol_state_machine = Some(psm);
    }

    pub fn set_config(&mut self, config: SessionFuzzerConfig) {
        self.config = config;
    }

    pub fn get_session_count(&self) -> usize {
        self.sessions.len()
    }

    pub fn get_random_session(&mut self) -> Option<MessageSequence> {
        if self.sessions.is_empty() {
            return None;
        }
        let idx = self.rng.gen_range(0..self.sessions.len());
        Some(self.sessions[idx].clone())
    }

    pub fn get_session_for_state(&self, state: &str) -> Vec<&MessageSequence> {
        self.sessions
            .iter()
            .filter(|s| {
                s.messages
                    .first()
                    .map(|m| m.is_valid_for_state(state))
                    .unwrap_or(false)
            })
            .collect()
    }

    fn save_recorded_session(&self, session: &RecordedSession) -> Result<()> {
        let filename = format!("session_{}.json", session.id);
        let path = self.recorded_sessions_dir.join(filename);
        let json = serde_json::to_string_pretty(session)?;
        fs::write(path, json)?;
        Ok(())
    }

    pub fn load_recorded_sessions(&mut self) -> Result<()> {
        if !self.recorded_sessions_dir.exists() {
            return Ok(());
        }

        for entry in fs::read_dir(&self.recorded_sessions_dir)? {
            let entry = entry?;
            let path = entry.path();
            if path.extension().and_then(|s| s.to_str()) == Some("json") {
                if let Ok(content) = fs::read_to_string(&path) {
                    if let Ok(session) = serde_json::from_str::<RecordedSession>(&content) {
                        self.recorded_sessions.push(session);
                    }
                }
            }
        }

        Ok(())
    }

    pub fn get_recorded_sessions_as_seeds(&self) -> Vec<MessageSequence> {
        self.recorded_sessions
            .iter()
            .map(|s| s.to_seed_sequence())
            .collect()
    }

    pub fn create_session_from_messages(&self, messages: Vec<Vec<u8>>) -> MessageSequence {
        let msgs: Vec<Message> = messages.into_iter().map(Message::new).collect();
        MessageSequence::from_messages(msgs)
    }
}

pub struct SessionExecutor {
    #[allow(dead_code)]
    timeout: Duration,
}

impl SessionExecutor {
    pub fn new(timeout: Duration) -> Self {
        Self {
            timeout,
        }
    }

    pub fn execute_session(
        &mut self,
        sequence: &MessageSequence,
        coverage_engine: &mut CoverageEngine,
    ) -> SessionResult {
        let start = Instant::now();
        let mut message_results = Vec::new();
        let mut all_success = true;
        let mut crashed = false;
        let crash_info = None;
        let mut completed_message_ids = Vec::new();

        for message in &sequence.messages {
            if !message.dependencies_satisfied(&completed_message_ids) {
                message_results.push(MessageResult {
                    message_id: message.id.clone(),
                    success: false,
                    response: None,
                    response_type: None,
                    execution_result: None,
                    duration: Duration::from_secs(0),
                    error_message: Some("Dependencies not satisfied".to_string()),
                });
                all_success = false;
                continue;
            }

            let msg_start = Instant::now();
            let result = coverage_engine.run_target(&message.data);
            let duration = msg_start.elapsed();

            match result {
                Ok(exec_result) => {
                    let success = exec_result.exit_code == 0 && !exec_result.crashed && !exec_result.timeout;
                    
                    let msg_result = MessageResult {
                        message_id: message.id.clone(),
                        success,
                        response: exec_result.stdout.clone(),
                        response_type: None,
                        execution_result: Some(exec_result.clone()),
                        duration,
                        error_message: if !success {
                            Some("Execution failed".to_string())
                        } else {
                            None
                        },
                    };

                    if exec_result.crashed {
                        crashed = true;
                    }

                    if msg_result.success {
                        completed_message_ids.push(message.id.clone());
                    } else {
                        all_success = false;
                    }

                    message_results.push(msg_result);
                }
                Err(e) => {
                    message_results.push(MessageResult {
                        message_id: message.id.clone(),
                        success: false,
                        response: None,
                        response_type: None,
                        execution_result: None,
                        duration,
                        error_message: Some(format!("Execution error: {}", e)),
                    });
                    all_success = false;
                }
            }

            if crashed {
                break;
            }
        }

        SessionResult {
            session_id: sequence.id.clone(),
            message_results,
            all_success,
            final_state: None,
            crashed,
            crash_info,
            total_duration: start.elapsed(),
            coverage: None,
        }
    }
}

pub struct StateAwareMutator {
    mutator: Mutator,
    protocol_state_machine: Option<ProtocolStateMachine>,
    strategy: SessionMutationStrategy,
    rng: Pcg64,
}

impl StateAwareMutator {
    pub fn new(seed: u64) -> Self {
        Self {
            mutator: Mutator::new(seed),
            protocol_state_machine: None,
            strategy: SessionMutationStrategy::default(),
            rng: Pcg64::seed_from_u64(seed),
        }
    }

    pub fn set_protocol_state_machine(&mut self, psm: ProtocolStateMachine) {
        self.protocol_state_machine = Some(psm);
    }

    pub fn set_strategy(&mut self, strategy: SessionMutationStrategy) {
        self.strategy = strategy;
    }

    pub fn mutator(&self) -> &Mutator {
        &self.mutator
    }

    pub fn mutator_mut(&mut self) -> &mut Mutator {
        &mut self.mutator
    }

    pub fn mutate_session(
        &mut self,
        sequence: &MessageSequence,
        current_state: Option<&str>,
    ) -> Option<MessageSequence> {
        if sequence.messages.is_empty() {
            return None;
        }

        let mut mutated = sequence.clone();
        let mutate_single = self.strategy.mutate_single_message;
        let mutate_entire = self.strategy.mutate_entire_sequence;
        let respect_deps = self.strategy.respect_dependencies;

        if mutate_single {
            self.mutate_single_message(&mut mutated, current_state)?;
        } else if mutate_entire {
            self.mutate_all_messages(&mut mutated, current_state);
        }

        if respect_deps {
            if !Self::validate_mutated_dependencies_static(&mutated) {
                return None;
            }
        }

        Some(mutated)
    }

    fn mutate_single_message(
        &mut self,
        sequence: &mut MessageSequence,
        current_state: Option<&str>,
    ) -> Option<()> {
        let state_aware = self.strategy.state_aware;
        let valid_indices: Vec<usize> = sequence
            .messages
            .iter()
            .enumerate()
            .filter(|(_, msg)| {
                if state_aware {
                    if let Some(state) = current_state {
                        msg.is_valid_for_state(state)
                    } else {
                        true
                    }
                } else {
                    true
                }
            })
            .map(|(i, _)| i)
            .collect();

        if valid_indices.is_empty() {
            return None;
        }

        let idx = valid_indices[self.rng.gen_range(0..valid_indices.len())];
        let msg = &mut sequence.messages[idx];

        let _mutation_type = self.select_mutation_type();
        let (mutated_data, _) = self.mutator.mutate(&msg.data);
        msg.data = mutated_data;

        Some(())
    }

    fn mutate_all_messages(&mut self, sequence: &mut MessageSequence, current_state: Option<&str>) {
        let state_aware = self.strategy.state_aware;
        for msg in &mut sequence.messages {
            if state_aware {
                if let Some(state) = current_state {
                    if !msg.is_valid_for_state(state) {
                        continue;
                    }
                }
            }

            if self.rng.gen_bool(0.5) {
                let _mutation_type = self.select_mutation_type();
                let (mutated_data, _) = self.mutator.mutate(&msg.data);
                msg.data = mutated_data;
            }
        }
    }

    fn validate_mutated_dependencies_static(sequence: &MessageSequence) -> bool {
        sequence.validate_dependencies().is_empty()
    }

    fn select_mutation_type(&mut self) -> MutationType {
        let weights = &self.strategy.mutation_weights;
        let total_weight: u32 = weights.values().sum();

        if total_weight == 0 {
            return MutationType::BitFlip;
        }

        let mut r = self.rng.gen_range(0..total_weight);
        for (mtype, &weight) in weights {
            if r < weight {
                return mtype.clone();
            }
            r -= weight;
        }

        MutationType::BitFlip
    }

    pub fn generate_session_from_state(
        &mut self,
        protocol_states: &ProtocolStateMachine,
        max_length: usize,
    ) -> Option<MessageSequence> {
        let mut sequence = MessageSequence::new();
        let mut current_state = protocol_states.initial_state.clone();
        let mut completed_ids = Vec::new();

        for _ in 0..max_length {
            let valid_types = protocol_states.get_valid_message_types(&current_state);
            if valid_types.is_empty() {
                break;
            }

            let msg_type_idx = self.rng.gen_range(0..valid_types.len());
            let msg_type = &valid_types[msg_type_idx];

            let mut msg = Message::new(vec![]);
            msg.message_type = Some(msg_type.clone());
            msg.valid_states = vec![current_state.clone()];
            msg.depends_on_messages = completed_ids.clone();

            if !msg.data.is_empty() {
                let (mutated, _) = self.mutator.mutate(&msg.data);
                msg.data = mutated;
            }

            completed_ids.push(msg.id.clone());
            sequence.add_message(msg);

            if let Some(next_state) = protocol_states.get_next_state(&current_state, msg_type) {
                current_state = next_state;
            }
        }

        if sequence.messages.is_empty() {
            None
        } else {
            Some(sequence)
        }
    }
}

pub struct MessageDependencyTracker {
    completed_messages: HashSet<String>,
    message_dependencies: HashMap<String, Vec<String>>,
    dependency_graph: HashMap<String, Vec<String>>,
}

impl MessageDependencyTracker {
    pub fn new() -> Self {
        Self {
            completed_messages: HashSet::new(),
            message_dependencies: HashMap::new(),
            dependency_graph: HashMap::new(),
        }
    }

    pub fn add_message(&mut self, msg_id: String, dependencies: Vec<String>) {
        self.message_dependencies.insert(msg_id.clone(), dependencies.clone());
        for dep in &dependencies {
            self.dependency_graph
                .entry(dep.clone())
                .or_insert_with(Vec::new)
                .push(msg_id.clone());
        }
    }

    pub fn mark_completed(&mut self, msg_id: &str) {
        self.completed_messages.insert(msg_id.to_string());
    }

    pub fn is_ready(&self, msg_id: &str) -> bool {
        if let Some(deps) = self.message_dependencies.get(msg_id) {
            deps.iter().all(|d| self.completed_messages.contains(d))
        } else {
            true
        }
    }

    pub fn get_ready_messages<'a>(&self, sequence: &'a MessageSequence) -> Vec<&'a Message> {
        sequence
            .messages
            .iter()
            .filter(|m| self.is_ready(&m.id))
            .collect()
    }

    pub fn get_dependents(&self, msg_id: &str) -> Vec<String> {
        self.dependency_graph
            .get(msg_id)
            .cloned()
            .unwrap_or_default()
    }

    pub fn validate_sequence(&self, sequence: &MessageSequence) -> Vec<String> {
        sequence.validate_dependencies()
    }

    pub fn reset(&mut self) {
        self.completed_messages.clear();
    }
}

impl Default for MessageDependencyTracker {
    fn default() -> Self {
        Self::new()
    }
}

pub struct MultiTargetFuzzer {
    server: Option<TargetConfig>,
    client: Option<TargetConfig>,
    sessions: Vec<MultiTargetSession>,
    rng: Pcg64,
}

impl MultiTargetFuzzer {
    pub fn new(seed: u64) -> Self {
        Self {
            server: None,
            client: None,
            sessions: Vec::new(),
            rng: Pcg64::seed_from_u64(seed),
        }
    }

    pub fn set_server(&mut self, config: TargetConfig) {
        self.server = Some(config);
    }

    pub fn set_client(&mut self, config: TargetConfig) {
        self.client = Some(config);
    }

    pub fn add_session(&mut self, session: MultiTargetSession) {
        self.sessions.push(session);
    }

    pub fn run_session(&mut self, _session: &MultiTargetSession) -> Result<SessionResult> {
        unimplemented!("Multi-target fuzzing requires network integration")
    }

    pub fn get_random_session(&mut self) -> Option<MultiTargetSession> {
        if self.sessions.is_empty() {
            return None;
        }
        let idx = self.rng.gen_range(0..self.sessions.len());
        Some(self.sessions[idx].clone())
    }
}

pub struct SessionRecorder {
    current_session: Option<MessageSequence>,
    recordings: Vec<RecordedSession>,
    is_recording: bool,
    source: String,
}

impl SessionRecorder {
    pub fn new(source: String) -> Self {
        Self {
            current_session: None,
            recordings: Vec::new(),
            is_recording: false,
            source,
        }
    }

    pub fn start_recording(&mut self, name: Option<String>) {
        let mut session = MessageSequence::new();
        session.name = name;
        self.current_session = Some(session);
        self.is_recording = true;
    }

    pub fn record_message(&mut self, data: Vec<u8>, direction: crate::types::MessageDirection) {
        if !self.is_recording {
            return;
        }

        if let Some(ref mut session) = self.current_session {
            let mut msg = Message::new(data);
            msg.direction = direction;
            msg.timestamp = Some(Utc::now());
            session.add_message(msg);
        }
    }

    pub fn record_message_with_type(
        &mut self,
        data: Vec<u8>,
        direction: crate::types::MessageDirection,
        message_type: String,
    ) {
        if !self.is_recording {
            return;
        }

        if let Some(ref mut session) = self.current_session {
            let mut msg = Message::with_type(data, message_type);
            msg.direction = direction;
            msg.timestamp = Some(Utc::now());
            session.add_message(msg);
        }
    }

    pub fn stop_recording(&mut self, success: bool, notes: Option<String>) -> Option<RecordedSession> {
        if !self.is_recording {
            return None;
        }

        self.is_recording = false;

        if let Some(session) = self.current_session.take() {
            let recorded = RecordedSession {
                id: session.id.clone(),
                name: session.name.clone(),
                sequence: session,
                recorded_at: Utc::now(),
                source: self.source.clone(),
                success,
                notes,
            };
            self.recordings.push(recorded.clone());
            Some(recorded)
        } else {
            None
        }
    }

    pub fn is_recording(&self) -> bool {
        self.is_recording
    }

    pub fn get_recordings(&self) -> &[RecordedSession] {
        &self.recordings
    }

    pub fn save_recordings_to_dir(&self, dir: &Path) -> Result<()> {
        fs::create_dir_all(dir)?;
        for recording in &self.recordings {
            let filename = format!("recording_{}.json", recording.id);
            let path = dir.join(filename);
            let json = serde_json::to_string_pretty(recording)?;
            fs::write(path, json)?;
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn test_session_manager_basic() {
        let dir = tempdir().unwrap();
        let mut manager = SessionManager::new(dir.path().to_path_buf(), 12345);

        assert_eq!(manager.get_session_count(), 0);

        let msg1 = Message::new(vec![0x01, 0x02, 0x03]);
        let msg2 = Message::new(vec![0x04, 0x05, 0x06]);
        let seq = MessageSequence::from_messages(vec![msg1, msg2]);
        manager.add_session(seq);

        assert_eq!(manager.get_session_count(), 1);
    }

    #[test]
    fn test_message_dependency_tracker() {
        let mut tracker = MessageDependencyTracker::new();

        tracker.add_message("msg1".to_string(), vec![]);
        tracker.add_message("msg2".to_string(), vec!["msg1".to_string()]);
        tracker.add_message("msg3".to_string(), vec!["msg1".to_string(), "msg2".to_string()]);

        assert!(tracker.is_ready("msg1"));
        assert!(!tracker.is_ready("msg2"));
        assert!(!tracker.is_ready("msg3"));

        tracker.mark_completed("msg1");
        assert!(tracker.is_ready("msg2"));
        assert!(!tracker.is_ready("msg3"));

        tracker.mark_completed("msg2");
        assert!(tracker.is_ready("msg3"));
    }

    #[test]
    fn test_session_dependency_validation() {
        let mut msg1 = Message::new(vec![0x01]);
        msg1.id = "msg1".to_string();

        let mut msg2 = Message::new(vec![0x02]);
        msg2.id = "msg2".to_string();
        msg2.depends_on_messages = vec!["msg1".to_string()];

        let mut msg3 = Message::new(vec![0x03]);
        msg3.id = "msg3".to_string();
        msg3.depends_on_messages = vec!["msg5".to_string()];

        let sequence = MessageSequence::from_messages(vec![msg1, msg2, msg3]);
        let errors = sequence.validate_dependencies();

        assert!(!errors.is_empty());
    }

    #[test]
    fn test_state_aware_mutator() {
        let mut mutator = StateAwareMutator::new(12345);

        let msg1 = Message::new(vec![0x01, 0x02, 0x03]);
        let sequence = MessageSequence::from_messages(vec![msg1]);

        let mutated = mutator.mutate_session(&sequence, None);
        assert!(mutated.is_some());
    }

    #[test]
    fn test_session_recorder() {
        let mut recorder = SessionRecorder::new("test".to_string());

        recorder.start_recording(Some("test_session".to_string()));
        assert!(recorder.is_recording());

        recorder.record_message(vec![0x01, 0x02], crate::types::MessageDirection::ClientToServer);
        recorder.record_message(vec![0x03, 0x04], crate::types::MessageDirection::ServerToClient);

        let recorded = recorder.stop_recording(true, None);
        assert!(recorded.is_some());
        assert!(!recorder.is_recording());

        let recorded = recorded.unwrap();
        assert_eq!(recorded.sequence.messages.len(), 2);
    }

    #[test]
    fn test_protocol_state_machine() {
        let mut psm = ProtocolStateMachine::new("initial".to_string());

        psm.message_type_for_state
            .insert("initial".to_string(), vec!["hello".to_string()]);
        psm.message_type_for_state
            .insert("connected".to_string(), vec!["data".to_string(), "ping".to_string()]);

        let valid_types = psm.get_valid_message_types("initial");
        assert_eq!(valid_types, vec!["hello".to_string()]);

        let valid_types = psm.get_valid_message_types("connected");
        assert_eq!(valid_types.len(), 2);

        let rule = crate::types::StateTransitionRule {
            from_state: "initial".to_string(),
            to_state: "connected".to_string(),
            message_type: "hello".to_string(),
            required_response_type: Some("hello_ack".to_string()),
            probability: 1.0,
        };
        psm.add_transition(rule);

        let next_state = psm.get_next_state("initial", "hello");
        assert_eq!(next_state, Some("connected".to_string()));
    }
}
