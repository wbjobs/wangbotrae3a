use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};

use anyhow::Result;
use petgraph::graph::{DiGraph, NodeIndex};
use petgraph::dot::{Config, Dot};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::types::{Coverage, ProgramState, StateMachine, StateTransition, MemoryRegion, Registers};

pub struct StateMachineInferrer {
    states: HashMap<String, ProgramState>,
    transitions: Vec<StateTransition>,
    transition_counts: HashMap<(String, String), u64>,
    initial_state: Option<String>,
    current_state: Option<String>,
    _output_dir: PathBuf,
}

impl StateMachineInferrer {
    pub fn new(output_dir: PathBuf) -> Self {
        Self {
            states: HashMap::new(),
            transitions: Vec::new(),
            transition_counts: HashMap::new(),
            initial_state: None,
            current_state: None,
            _output_dir: output_dir,
        }
    }

    pub fn record_execution(
        &mut self,
        input: &[u8],
        coverage: &Coverage,
        registers: &Registers,
    ) -> String {
        let state = self.create_program_state(coverage, registers);
        let state_id = state.id.clone();

        if self.initial_state.is_none() {
            self.initial_state = Some(state_id.clone());
        }

        let from_state = self.current_state.clone();
        if let Some(from) = &from_state {
            self.add_transition(from, &state_id, input);
        }

        self.states.entry(state_id.clone()).or_insert(state);
        self.current_state = Some(state_id.clone());

        state_id
    }

    pub fn record_execution_with_memory(
        &mut self,
        input: &[u8],
        coverage: &Coverage,
        registers: &Registers,
        memory_regions: Vec<MemoryRegion>,
    ) -> String {
        let state_hash = self.calculate_state_hash(coverage, registers, &memory_regions);
        let state_id = format!("state_{:016x}", state_hash);

        let coverage_signature: Vec<u64> = coverage.edges.iter().copied().take(100).collect();

        let state = ProgramState {
            id: state_id.clone(),
            state_hash,
            coverage_signature,
            memory_regions,
            registers: registers.clone(),
        };

        if self.initial_state.is_none() {
            self.initial_state = Some(state_id.clone());
        }

        let from_state = self.current_state.clone();
        if let Some(from) = &from_state {
            self.add_transition(from, &state_id, input);
        }

        self.states.entry(state_id.clone()).or_insert(state);
        self.current_state = Some(state_id.clone());

        state_id
    }

    fn create_program_state(&self, coverage: &Coverage, registers: &Registers) -> ProgramState {
        let state_hash = self.calculate_state_hash_simple(coverage, registers);
        let state_id = format!("state_{:016x}", state_hash);

        let coverage_signature: Vec<u64> = coverage.edges.iter().copied().take(100).collect();

        ProgramState {
            id: state_id,
            state_hash,
            coverage_signature,
            memory_regions: Vec::new(),
            registers: registers.clone(),
        }
    }

    fn calculate_state_hash(&self, coverage: &Coverage, registers: &Registers, memory: &[MemoryRegion]) -> u64 {
        let mut hasher = Sha256::new();
        
        for edge in &coverage.edges {
            hasher.update(edge.to_le_bytes());
        }
        
        hasher.update(registers.rax.to_le_bytes());
        hasher.update(registers.rbx.to_le_bytes());
        hasher.update(registers.rcx.to_le_bytes());
        hasher.update(registers.rdx.to_le_bytes());
        hasher.update(registers.rip.to_le_bytes());
        hasher.update(registers.rsp.to_le_bytes());
        
        for region in memory {
            hasher.update(region.start.to_le_bytes());
            hasher.update(region.end.to_le_bytes());
            hasher.update(region.permissions.as_bytes());
        }
        
        let result = hasher.finalize();
        let mut hash = [0u8; 8];
        hash.copy_from_slice(&result[..8]);
        u64::from_le_bytes(hash)
    }

    fn calculate_state_hash_simple(&self, coverage: &Coverage, registers: &Registers) -> u64 {
        let mut hasher = Sha256::new();
        
        let mut edges: Vec<&u64> = coverage.edges.iter().collect();
        edges.sort();
        for edge in edges {
            hasher.update(edge.to_le_bytes());
        }
        
        hasher.update(registers.rip.to_le_bytes());
        hasher.update(registers.rsp.to_le_bytes());
        hasher.update(registers.rax.to_le_bytes());
        
        let result = hasher.finalize();
        let mut hash = [0u8; 8];
        hash.copy_from_slice(&result[..8]);
        u64::from_le_bytes(hash)
    }

    fn add_transition(&mut self, from: &str, to: &str, input: &[u8]) {
        let key = (from.to_string(), to.to_string());
        let count = self.transition_counts.entry(key.clone()).or_insert(0);
        *count += 1;

        if let Some(existing) = self.transitions.iter_mut().find(|t| t.from_state == from && t.to_state == to) {
            existing.count += 1;
            if input.len() < existing.input.len() {
                existing.input = input.to_vec();
            }
        } else {
            self.transitions.push(StateTransition {
                from_state: from.to_string(),
                to_state: to.to_string(),
                input: input.to_vec(),
                count: 1,
            });
        }
    }

    pub fn infer_state_machine(&self) -> StateMachine {
        let mut accepting_states = HashSet::new();
        
        for state_id in self.states.keys() {
            let has_outgoing = self.transitions.iter().any(|t| &t.from_state == state_id);
            let has_incoming = self.transitions.iter().any(|t| &t.to_state == state_id);
            
            if !has_outgoing && has_incoming {
                accepting_states.insert(state_id.clone());
            }
        }

        StateMachine {
            states: self.states.clone(),
            transitions: self.transitions.clone(),
            initial_state: self.initial_state.clone().unwrap_or_default(),
            accepting_states,
        }
    }

    pub fn export_dot(&self, output_path: &Path) -> Result<()> {
        let mut graph = DiGraph::<String, String>::new();
        let mut node_indices = HashMap::new();

        for (id, state) in &self.states {
            let label = self.format_state_label(state);
            let idx = graph.add_node(label);
            node_indices.insert(id.clone(), idx);
        }

        for transition in &self.transitions {
            let from_idx = node_indices.get(&transition.from_state).copied().unwrap_or(NodeIndex::new(0));
            let to_idx = node_indices.get(&transition.to_state).copied().unwrap_or(NodeIndex::new(0));
            
            let label = self.format_transition_label(transition);
            graph.add_edge(from_idx, to_idx, label);
        }

        let dot = Dot::with_config(&graph, &[Config::EdgeNoLabel, Config::NodeNoLabel]);
        let _dot_str = format!("{:?}", dot);

        let mut result = String::new();
        result.push_str("digraph StateMachine {\n");
        result.push_str("  rankdir=LR;\n");
        result.push_str("  node [shape=circle, style=filled, fillcolor=white];\n\n");
        
        if let Some(initial) = &self.initial_state {
            result.push_str(&format!("  \"start\" [shape=point];\n"));
            result.push_str(&format!("  \"start\" -> \"{}\";\n\n", initial));
        }

        for (id, state) in &self.states {
            let label = self.format_state_label(state);
            result.push_str(&format!("  \"{}\" [label=\"{}\"];\n", id, label));
        }
        result.push_str("\n");

        for transition in &self.transitions {
            let label = self.format_transition_label(transition);
            result.push_str(&format!(
                "  \"{}\" -> \"{}\" [label=\"{}\"];\n",
                transition.from_state, transition.to_state, label
            ));
        }

        result.push_str("}\n");

        fs::create_dir_all(output_path.parent().unwrap_or(Path::new(".")))?;
        fs::write(output_path, result)?;

        Ok(())
    }

    fn format_state_label(&self, state: &ProgramState) -> String {
        let blocks = state.coverage_signature.len();
        format!("{}\\nblocks: {}\\nrip: {:x}", state.id, blocks, state.registers.rip)
            .replace('"', "\\\"")
    }

    fn format_transition_label(&self, transition: &StateTransition) -> String {
        let input_preview: String = transition.input
            .iter()
            .take(8)
            .map(|b| format!("{:02x}", b))
            .collect::<Vec<_>>()
            .join(" ");
        
        let suffix = if transition.input.len() > 8 { "..." } else { "" };
        
        format!("{} ({} bytes, {}x)", input_preview + suffix, transition.input.len(), transition.count)
            .replace('"', "\\\"")
    }

    pub fn load_from_logs(&mut self, logs_dir: &Path) -> Result<()> {
        if logs_dir.is_dir() {
            for entry in fs::read_dir(logs_dir)? {
                let entry = entry?;
                let path = entry.path();
                
                if path.is_file() && path.extension().and_then(|e| e.to_str()) == Some("json") {
                    if let Ok(session) = self.load_session_file(&path) {
                        for (input, coverage, registers) in session {
                            self.record_execution(&input, &coverage, &registers);
                        }
                    }
                }
            }
        }

        Ok(())
    }

    fn load_session_file(&self, path: &Path) -> Result<Vec<(Vec<u8>, Coverage, Registers)>> {
        let content = fs::read_to_string(path)?;
        let sessions: Vec<SessionEntry> = serde_json::from_str(&content)?;
        
        let mut result = Vec::new();
        for entry in sessions {
            result.push((entry.input, entry.coverage, entry.registers));
        }
        
        Ok(result)
    }

    pub fn save_session(&self, output_path: &Path, inputs: &[Vec<u8>], coverages: &[Coverage], registers: &[Registers]) -> Result<()> {
        let mut entries = Vec::new();
        
        for i in 0..inputs.len() {
            entries.push(SessionEntry {
                input: inputs[i].clone(),
                coverage: coverages[i].clone(),
                registers: registers[i].clone(),
            });
        }

        let json = serde_json::to_string_pretty(&entries)?;
        fs::create_dir_all(output_path.parent().unwrap_or(Path::new(".")))?;
        fs::write(output_path, json)?;

        Ok(())
    }

    pub fn states(&self) -> &HashMap<String, ProgramState> {
        &self.states
    }

    pub fn transitions(&self) -> &[StateTransition] {
        &self.transitions
    }

    pub fn get_most_frequent_transitions(&self, limit: usize) -> Vec<&StateTransition> {
        let mut sorted: Vec<&StateTransition> = self.transitions.iter().collect();
        sorted.sort_by_key(|t| std::cmp::Reverse(t.count));
        sorted.into_iter().take(limit).collect()
    }

    pub fn get_dead_ends(&self) -> Vec<&String> {
        self.states
            .keys()
            .filter(|state_id| {
                !self.transitions.iter().any(|t| &t.from_state == *state_id)
                    && self.transitions.iter().any(|t| &t.to_state == *state_id)
            })
            .collect()
    }

    pub fn get_coverage_gain_per_transition(&self) -> HashMap<(String, String), usize> {
        let mut gains = HashMap::new();
        
        for transition in &self.transitions {
            let from_state = self.states.get(&transition.from_state);
            let to_state = self.states.get(&transition.to_state);
            
            if let (Some(from), Some(to)) = (from_state, to_state) {
                let gain = to.coverage_signature.len().saturating_sub(from.coverage_signature.len());
                gains.insert(
                    (transition.from_state.clone(), transition.to_state.clone()),
                    gain,
                );
            }
        }
        
        gains
    }

    pub fn reset(&mut self) {
        self.states.clear();
        self.transitions.clear();
        self.transition_counts.clear();
        self.initial_state = None;
        self.current_state = None;
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct SessionEntry {
    input: Vec<u8>,
    coverage: Coverage,
    registers: Registers,
}

pub fn merge_state_machines(machines: &[StateMachine]) -> StateMachine {
    let mut merged_states = HashMap::new();
    let mut merged_transitions = Vec::new();
    let mut initial_state = String::new();
    let mut accepting_states = HashSet::new();

    for machine in machines {
        merged_states.extend(machine.states.clone());
        merged_transitions.extend(machine.transitions.clone());
        accepting_states.extend(machine.accepting_states.clone());
        
        if initial_state.is_empty() {
            initial_state = machine.initial_state.clone();
        }
    }

    let mut transition_map: HashMap<(String, String), StateTransition> = HashMap::new();
    for t in merged_transitions {
        let key = (t.from_state.clone(), t.to_state.clone());
        if let Some(existing) = transition_map.get_mut(&key) {
            existing.count += t.count;
        } else {
            transition_map.insert(key, t);
        }
    }
    merged_transitions = transition_map.into_values().collect();

    StateMachine {
        states: merged_states,
        transitions: merged_transitions,
        initial_state,
        accepting_states,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[test]
    fn test_state_machine_inferrer_new() {
        let temp = TempDir::new().unwrap();
        let mut inferrer = StateMachineInferrer::new(temp.path().to_path_buf());
        assert!(inferrer.states().is_empty());
        assert!(inferrer.transitions().is_empty());
    }

    #[test]
    fn test_record_execution() {
        let temp = TempDir::new().unwrap();
        let mut inferrer = StateMachineInferrer::new(temp.path().to_path_buf());

        let mut coverage1 = Coverage::new();
        coverage1.edges.insert(0x400000_00400010);
        coverage1.blocks.insert(0x400000);

        let mut registers = Registers::new();
        registers.rip = 0x400000;

        let state1 = inferrer.record_execution(&[0x01, 0x02], &coverage1, &registers);
        assert_eq!(inferrer.states().len(), 1);

        let mut coverage2 = Coverage::new();
        coverage2.edges.insert(0x400000_00400010);
        coverage2.edges.insert(0x400010_00400020);
        coverage2.blocks.insert(0x400000);
        coverage2.blocks.insert(0x400010);

        registers.rip = 0x400010;
        let state2 = inferrer.record_execution(&[0x03, 0x04], &coverage2, &registers);
        
        assert_ne!(state1, state2);
        assert_eq!(inferrer.states().len(), 2);
        assert_eq!(inferrer.transitions().len(), 1);
    }

    #[test]
    fn test_infer_state_machine() {
        let temp = TempDir::new().unwrap();
        let mut inferrer = StateMachineInferrer::new(temp.path().to_path_buf());

        let mut coverage1 = Coverage::new();
        coverage1.edges.insert(0x400000_00400010);
        
        let mut coverage2 = Coverage::new();
        coverage2.edges.insert(0x400000_00400010);
        coverage2.edges.insert(0x400010_00400020);

        let registers = Registers::new();
        
        inferrer.record_execution(&[0x01], &coverage1, &registers);
        let mut reg2 = Registers::new();
        reg2.rip = 0x400010;
        inferrer.record_execution(&[0x02], &coverage2, &reg2);

        let fsm = inferrer.infer_state_machine();
        assert_eq!(fsm.states.len(), 2);
        assert_eq!(fsm.transitions.len(), 1);
        assert!(!fsm.initial_state.is_empty());
    }

    #[test]
    fn test_export_dot() {
        let temp = TempDir::new().unwrap();
        let mut inferrer = StateMachineInferrer::new(temp.path().to_path_buf());

        let coverage = Coverage::new();
        let registers = Registers::new();
        
        inferrer.record_execution(&[0x01], &coverage, &registers);

        let output = temp.path().join("fsm.dot");
        inferrer.export_dot(&output).unwrap();

        assert!(output.exists());
        let content = fs::read_to_string(&output).unwrap();
        assert!(content.contains("digraph StateMachine"));
        assert!(content.contains("rankdir=LR"));
    }

    #[test]
    fn test_get_dead_ends() {
        let temp = TempDir::new().unwrap();
        let mut inferrer = StateMachineInferrer::new(temp.path().to_path_buf());

        let mut coverage1 = Coverage::new();
        coverage1.edges.insert(0x01);
        
        let mut coverage2 = Coverage::new();
        coverage2.edges.insert(0x02);
        
        let mut coverage3 = Coverage::new();
        coverage3.edges.insert(0x03);

        let registers = Registers::new();
        
        inferrer.record_execution(&[0x01], &coverage1, &registers);
        let mut reg2 = Registers::new();
        reg2.rip = 0x400010;
        inferrer.record_execution(&[0x02], &coverage2, &reg2);
        let mut reg3 = Registers::new();
        reg3.rip = 0x400020;
        inferrer.record_execution(&[0x03], &coverage3, &reg3);

        let dead_ends = inferrer.get_dead_ends();
        assert_eq!(dead_ends.len(), 1);
    }

    #[test]
    fn test_merge_state_machines() {
        let mut fsm1 = StateMachine {
            states: HashMap::new(),
            transitions: vec![StateTransition {
                from_state: "s1".to_string(),
                to_state: "s2".to_string(),
                input: vec![0x01],
                count: 5,
            }],
            initial_state: "s1".to_string(),
            accepting_states: HashSet::new(),
        };

        let state1 = ProgramState {
            id: "s1".to_string(),
            state_hash: 1,
            coverage_signature: vec![],
            memory_regions: vec![],
            registers: Registers::new(),
        };
        fsm1.states.insert("s1".to_string(), state1);

        let mut fsm2 = StateMachine {
            states: HashMap::new(),
            transitions: vec![StateTransition {
                from_state: "s1".to_string(),
                to_state: "s2".to_string(),
                input: vec![0x02],
                count: 3,
            }],
            initial_state: "s1".to_string(),
            accepting_states: HashSet::new(),
        };

        let merged = merge_state_machines(&[fsm1, fsm2]);
        assert_eq!(merged.transitions.len(), 1);
        assert_eq!(merged.transitions[0].count, 8);
    }

    #[test]
    fn test_save_and_load_session() {
        let temp = TempDir::new().unwrap();
        let inferrer = StateMachineInferrer::new(temp.path().to_path_buf());

        let inputs = vec![vec![0x01, 0x02], vec![0x03, 0x04]];
        let coverages = vec![Coverage::new(), Coverage::new()];
        let registers = vec![Registers::new(), Registers::new()];

        let session_path = temp.path().join("session.json");
        inferrer.save_session(&session_path, &inputs, &coverages, &registers).unwrap();
        assert!(session_path.exists());

        let mut inferrer2 = StateMachineInferrer::new(temp.path().to_path_buf());
        inferrer2.load_from_logs(temp.path()).unwrap();
    }

    #[test]
    fn test_get_most_frequent_transitions() {
        let temp = TempDir::new().unwrap();
        let mut inferrer = StateMachineInferrer::new(temp.path().to_path_buf());

        for i in 0..10 {
            let mut coverage = Coverage::new();
            coverage.edges.insert(i as u64);
            let mut regs = Registers::new();
            regs.rip = 0x400000 + i as u64;
            inferrer.record_execution(&[i as u8], &coverage, &regs);
        }

        let frequent = inferrer.get_most_frequent_transitions(5);
        assert!(frequent.len() <= 5);
    }

    #[test]
    fn test_reset() {
        let temp = TempDir::new().unwrap();
        let mut inferrer = StateMachineInferrer::new(temp.path().to_path_buf());

        let coverage = Coverage::new();
        let registers = Registers::new();
        inferrer.record_execution(&[0x01], &coverage, &registers);

        assert_eq!(inferrer.states().len(), 1);
        inferrer.reset();
        assert!(inferrer.states().is_empty());
        assert!(inferrer.transitions().is_empty());
    }
}
