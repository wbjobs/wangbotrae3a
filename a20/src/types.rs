use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fmt;
use std::path::PathBuf;
use std::time::Duration;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Seed {
    pub id: String,
    pub data: Vec<u8>,
    pub metadata: SeedMetadata,
    pub fitness: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct SeedMetadata {
    pub source: SeedSource,
    pub protocol: Option<String>,
    pub message_type: Option<String>,
    pub timestamp: chrono::DateTime<chrono::Utc>,
    pub tags: HashSet<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Hash)]
pub enum SeedSource {
    Pcap { file: String, packet_index: usize },
    UserProvided { file: String },
    Generated { parent_id: Option<String> },
    Crashed { crash_id: String },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TestCase {
    pub id: String,
    pub data: Vec<u8>,
    pub parent_seed_id: String,
    pub mutation_type: Option<MutationType>,
    pub execution_result: Option<ExecutionResult>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Hash)]
pub enum MutationType {
    BitFlip,
    ByteFlip,
    ByteSwap,
    ArithmeticAdd,
    ArithmeticSub,
    BoundaryValue,
    CrcCorrupt,
    BlockDelete,
    BlockDuplicate,
    BlockInsert,
    Splice { other_seed_id: String },
    TlvAware,
    TlvLengthMismatch,
}

impl fmt::Display for MutationType {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            MutationType::BitFlip => write!(f, "bit_flip"),
            MutationType::ByteFlip => write!(f, "byte_flip"),
            MutationType::ByteSwap => write!(f, "byte_swap"),
            MutationType::ArithmeticAdd => write!(f, "arithmetic_add"),
            MutationType::ArithmeticSub => write!(f, "arithmetic_sub"),
            MutationType::BoundaryValue => write!(f, "boundary_value"),
            MutationType::CrcCorrupt => write!(f, "crc_corrupt"),
            MutationType::BlockDelete => write!(f, "block_delete"),
            MutationType::BlockDuplicate => write!(f, "block_duplicate"),
            MutationType::BlockInsert => write!(f, "block_insert"),
            MutationType::Splice { .. } => write!(f, "splice"),
            MutationType::TlvAware => write!(f, "tlv_aware"),
            MutationType::TlvLengthMismatch => write!(f, "tlv_length_mismatch"),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct ExecutionResult {
    pub exit_code: i32,
    pub signal: Option<i32>,
    pub crashed: bool,
    pub timeout: bool,
    pub duration: Duration,
    pub coverage: Coverage,
    pub registers: Option<Registers>,
    pub call_stack: Option<CallStack>,
    pub stdout: Option<Vec<u8>>,
    pub stderr: Option<Vec<u8>>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Coverage {
    pub edges: HashSet<u64>,
    pub blocks: HashSet<u64>,
    pub edge_counts: HashMap<u64, u32>,
}

impl Coverage {
    pub fn new() -> Self {
        Self {
            edges: HashSet::new(),
            blocks: HashSet::new(),
            edge_counts: HashMap::new(),
        }
    }

    pub fn merge(&mut self, other: &Coverage) {
        self.edges.extend(other.edges.iter());
        self.blocks.extend(other.blocks.iter());
        for (edge, count) in &other.edge_counts {
            *self.edge_counts.entry(*edge).or_insert(0) += count;
        }
    }

    pub fn count_new_edges(&self, other: &Coverage) -> usize {
        other.edges.difference(&self.edges).count()
    }
}

impl Default for Coverage {
    fn default() -> Self {
        Self::new()
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct Registers {
    pub rax: u64,
    pub rbx: u64,
    pub rcx: u64,
    pub rdx: u64,
    pub rsi: u64,
    pub rdi: u64,
    pub rbp: u64,
    pub rsp: u64,
    pub r8: u64,
    pub r9: u64,
    pub r10: u64,
    pub r11: u64,
    pub r12: u64,
    pub r13: u64,
    pub r14: u64,
    pub r15: u64,
    pub rip: u64,
    pub eflags: u64,
}

impl Registers {
    pub fn new() -> Self {
        Self {
            rax: 0, rbx: 0, rcx: 0, rdx: 0,
            rsi: 0, rdi: 0, rbp: 0, rsp: 0,
            r8: 0, r9: 0, r10: 0, r11: 0,
            r12: 0, r13: 0, r14: 0, r15: 0,
            rip: 0, eflags: 0,
        }
    }
}

impl Default for Registers {
    fn default() -> Self {
        Self::new()
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct StackFrame {
    pub address: u64,
    pub symbol: Option<String>,
    pub module: Option<String>,
    pub file: Option<String>,
    pub line: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct CallStack {
    pub frames: Vec<StackFrame>,
}

impl CallStack {
    pub fn hash(&self) -> u64 {
        use sha2::{Sha256, Digest};
        let mut hasher = Sha256::new();
        for frame in &self.frames {
            hasher.update(frame.address.to_le_bytes());
            if let Some(symbol) = &frame.symbol {
                hasher.update(symbol.as_bytes());
            }
        }
        let result = hasher.finalize();
        let mut hash = [0u8; 8];
        hash.copy_from_slice(&result[..8]);
        u64::from_le_bytes(hash)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct CrashInfo {
    pub id: String,
    pub input_data: Vec<u8>,
    pub hash: u64,
    pub crash_type: CrashType,
    pub registers: Registers,
    pub call_stack: CallStack,
    pub coverage: Coverage,
    pub timestamp: chrono::DateTime<chrono::Utc>,
    pub parent_seed_id: Option<String>,
    pub is_duplicate: bool,
    pub duplicate_of: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Hash)]
pub enum CrashType {
    SegmentationFault,
    BusError,
    IllegalInstruction,
    FloatingPointError,
    StackOverflow,
    HeapCorruption,
    UseAfterFree,
    DoubleFree,
    AssertionFailure { message: String },
    Timeout,
    Unknown { signal: i32 },
}

impl CrashType {
    pub fn from_signal(signal: i32) -> Self {
        match signal {
            11 => CrashType::SegmentationFault,
            7 => CrashType::BusError,
            4 => CrashType::IllegalInstruction,
            8 => CrashType::FloatingPointError,
            6 => CrashType::Unknown { signal },
            other => CrashType::Unknown { signal: other },
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProgramState {
    pub id: String,
    pub state_hash: u64,
    pub coverage_signature: Vec<u64>,
    pub memory_regions: Vec<MemoryRegion>,
    pub registers: Registers,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MemoryRegion {
    pub start: u64,
    pub end: u64,
    pub permissions: String,
    pub name: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StateTransition {
    pub from_state: String,
    pub to_state: String,
    pub input: Vec<u8>,
    pub count: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StateMachine {
    pub states: HashMap<String, ProgramState>,
    pub transitions: Vec<StateTransition>,
    pub initial_state: String,
    pub accepting_states: HashSet<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FuzzerStats {
    pub total_executions: u64,
    pub crashes: u64,
    pub unique_crashes: u64,
    pub timeouts: u64,
    pub edges_found: usize,
    pub blocks_found: usize,
    pub seeds: usize,
    pub execs_per_sec: f64,
    pub running_time: Duration,
}

impl Default for FuzzerStats {
    fn default() -> Self {
        Self {
            total_executions: 0,
            crashes: 0,
            unique_crashes: 0,
            timeouts: 0,
            edges_found: 0,
            blocks_found: 0,
            seeds: 0,
            execs_per_sec: 0.0,
            running_time: Duration::from_secs(0),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Hash)]
pub enum TlvFormat {
    Standard,
    BerTlv,
    EmvTlv,
    Custom { type_size: u8, length_size: u8, little_endian: bool },
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct TlvField {
    pub type_: Vec<u8>,
    pub length: u64,
    pub value: Vec<u8>,
    pub type_offset: usize,
    pub length_offset: usize,
    pub value_offset: usize,
    pub children: Vec<TlvField>,
    pub format: TlvFormat,
}

impl TlvField {
    pub fn total_size(&self) -> usize {
        self.type_.len() + self.length_size() + self.value.len()
    }

    pub fn length_size(&self) -> usize {
        match &self.format {
            TlvFormat::Standard => 1,
            TlvFormat::BerTlv => {
                if self.length < 0x80 {
                    1
                } else if self.length <= 0xFF {
                    2
                } else if self.length <= 0xFFFF {
                    3
                } else if self.length <= 0xFFFFFF {
                    4
                } else {
                    5
                }
            }
            TlvFormat::EmvTlv => 1,
            TlvFormat::Custom { length_size, .. } => *length_size as usize,
        }
    }

    pub fn is_constructed(&self) -> bool {
        if let TlvFormat::BerTlv | TlvFormat::EmvTlv = self.format {
            !self.type_.is_empty() && (self.type_[0] & 0x20) != 0
        } else {
            !self.children.is_empty()
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct TlvStructure {
    pub fields: Vec<TlvField>,
    pub raw_data: Vec<u8>,
    pub format: TlvFormat,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub enum TlvMutationAction {
    ModifyType,
    ModifyLength { old_length: u64, new_length: u64 },
    ModifyValue { old_len: usize, new_len: usize },
    AddChild { child_type: Vec<u8> },
    RemoveChild { child_index: usize },
    InsertBytes { offset: usize, count: usize },
    DeleteBytes { offset: usize, count: usize },
    TruncateValue { new_len: usize },
    ExtendValue { additional_len: usize },
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct TlvMutationLogEntry {
    pub timestamp: chrono::DateTime<chrono::Utc>,
    pub field_path: Vec<usize>,
    pub action: TlvMutationAction,
    pub before_structure: Option<TlvStructure>,
    pub after_structure: Option<TlvStructure>,
    pub length_fixed: bool,
    pub notes: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct TlvMutationLog {
    pub entries: Vec<TlvMutationLogEntry>,
    pub max_entries: usize,
}

impl TlvMutationLog {
    pub fn new(max_entries: usize) -> Self {
        Self {
            entries: Vec::new(),
            max_entries,
        }
    }

    pub fn add_entry(&mut self, entry: TlvMutationLogEntry) {
        if self.entries.len() >= self.max_entries {
            self.entries.remove(0);
        }
        self.entries.push(entry);
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Hash)]
pub enum LengthFieldEndian {
    LittleEndian,
    BigEndian,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct LengthValidationResult {
    pub is_valid: bool,
    pub field_path: Vec<usize>,
    pub expected_length: u64,
    pub actual_length: u64,
    pub auto_fixed: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Hash)]
pub enum MessageDirection {
    ClientToServer,
    ServerToClient,
    Bidirectional,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Message {
    pub id: String,
    pub data: Vec<u8>,
    pub direction: MessageDirection,
    pub message_type: Option<String>,
    pub expected_response_types: Vec<String>,
    pub depends_on_messages: Vec<String>,
    pub valid_states: Vec<String>,
    pub timestamp: Option<chrono::DateTime<chrono::Utc>>,
    pub metadata: HashMap<String, String>,
}

impl Message {
    pub fn new(data: Vec<u8>) -> Self {
        Self {
            id: format!("msg_{}", uuid::Uuid::new_v4()),
            data,
            direction: MessageDirection::ClientToServer,
            message_type: None,
            expected_response_types: Vec::new(),
            depends_on_messages: Vec::new(),
            valid_states: Vec::new(),
            timestamp: None,
            metadata: HashMap::new(),
        }
    }

    pub fn with_type(data: Vec<u8>, message_type: String) -> Self {
        let mut msg = Self::new(data);
        msg.message_type = Some(message_type);
        msg
    }

    pub fn is_valid_for_state(&self, state: &str) -> bool {
        self.valid_states.is_empty() || self.valid_states.contains(&state.to_string())
    }

    pub fn dependencies_satisfied(&self, completed_messages: &[String]) -> bool {
        self.depends_on_messages
            .iter()
            .all(|dep| completed_messages.contains(dep))
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct MessageSequence {
    pub id: String,
    pub name: Option<String>,
    pub messages: Vec<Message>,
    pub protocol: Option<String>,
    pub description: Option<String>,
    pub tags: HashSet<String>,
}

impl MessageSequence {
    pub fn new() -> Self {
        Self {
            id: format!("seq_{}", uuid::Uuid::new_v4()),
            name: None,
            messages: Vec::new(),
            protocol: None,
            description: None,
            tags: HashSet::new(),
        }
    }

    pub fn from_messages(messages: Vec<Message>) -> Self {
        let mut seq = Self::new();
        seq.messages = messages;
        seq
    }

    pub fn add_message(&mut self, message: Message) {
        self.messages.push(message);
    }

    pub fn validate_dependencies(&self) -> Vec<String> {
        let mut errors = Vec::new();
        let mut completed = Vec::new();

        for (idx, msg) in self.messages.iter().enumerate() {
            if !msg.dependencies_satisfied(&completed) {
                errors.push(format!(
                    "Message {} (index {}) has unsatisfied dependencies",
                    msg.id, idx
                ));
            }
            completed.push(msg.id.clone());
        }

        errors
    }

    pub fn get_messages_for_state(&self, state: &str) -> Vec<&Message> {
        self.messages
            .iter()
            .filter(|m| m.is_valid_for_state(state))
            .collect()
    }
}

impl Default for MessageSequence {
    fn default() -> Self {
        Self::new()
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct MessageResult {
    pub message_id: String,
    pub success: bool,
    pub response: Option<Vec<u8>>,
    pub response_type: Option<String>,
    pub execution_result: Option<ExecutionResult>,
    pub duration: Duration,
    pub error_message: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct SessionResult {
    pub session_id: String,
    pub message_results: Vec<MessageResult>,
    pub all_success: bool,
    pub final_state: Option<String>,
    pub crashed: bool,
    pub crash_info: Option<CrashInfo>,
    pub total_duration: Duration,
    pub coverage: Option<Coverage>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Hash)]
pub enum TargetRole {
    Server,
    Client,
    Both,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct TargetConfig {
    pub path: PathBuf,
    pub role: TargetRole,
    pub args: Vec<String>,
    pub env: HashMap<String, String>,
    pub timeout: Duration,
}

impl TargetConfig {
    pub fn new(path: PathBuf, role: TargetRole) -> Self {
        Self {
            path,
            role,
            args: Vec::new(),
            env: HashMap::new(),
            timeout: Duration::from_secs(5),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct MultiTargetSession {
    pub id: String,
    pub server: Option<TargetConfig>,
    pub client: Option<TargetConfig>,
    pub sequence: MessageSequence,
    pub bidirectional: bool,
}

impl MultiTargetSession {
    pub fn new(server: TargetConfig, client: TargetConfig, sequence: MessageSequence) -> Self {
        Self {
            id: format!("multi_{}", uuid::Uuid::new_v4()),
            server: Some(server),
            client: Some(client),
            sequence,
            bidirectional: true,
        }
    }

    pub fn server_only(server: TargetConfig, sequence: MessageSequence) -> Self {
        Self {
            id: format!("multi_{}", uuid::Uuid::new_v4()),
            server: Some(server),
            client: None,
            sequence,
            bidirectional: false,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct RecordedSession {
    pub id: String,
    pub name: Option<String>,
    pub sequence: MessageSequence,
    pub recorded_at: chrono::DateTime<chrono::Utc>,
    pub source: String,
    pub success: bool,
    pub notes: Option<String>,
}

impl RecordedSession {
    pub fn to_seed_sequence(&self) -> MessageSequence {
        let mut seq = self.sequence.clone();
        seq.id = format!("seed_{}", self.id);
        seq
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Hash)]
pub enum SessionMode {
    SingleMessage,
    MessageSequence,
    MultiTarget,
    Recording,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct StateTransitionRule {
    pub from_state: String,
    pub to_state: String,
    pub message_type: String,
    pub required_response_type: Option<String>,
    pub probability: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct ProtocolStateMachine {
    pub states: HashSet<String>,
    pub initial_state: String,
    pub transitions: Vec<StateTransitionRule>,
    pub message_type_for_state: HashMap<String, Vec<String>>,
}

impl ProtocolStateMachine {
    pub fn new(initial_state: String) -> Self {
        let mut states = HashSet::new();
        states.insert(initial_state.clone());
        Self {
            states,
            initial_state,
            transitions: Vec::new(),
            message_type_for_state: HashMap::new(),
        }
    }

    pub fn add_transition(&mut self, rule: StateTransitionRule) {
        self.states.insert(rule.from_state.clone());
        self.states.insert(rule.to_state.clone());
        self.transitions.push(rule);
    }

    pub fn get_valid_message_types(&self, current_state: &str) -> Vec<String> {
        self.message_type_for_state
            .get(current_state)
            .cloned()
            .unwrap_or_default()
    }

    pub fn get_next_state(&self, from: &str, message_type: &str) -> Option<String> {
        self.transitions
            .iter()
            .find(|t| t.from_state == from && t.message_type == message_type)
            .map(|t| t.to_state.clone())
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct SessionMutationStrategy {
    pub mutate_entire_sequence: bool,
    pub mutate_single_message: bool,
    pub state_aware: bool,
    pub respect_dependencies: bool,
    pub mutation_weights: HashMap<MutationType, u32>,
}

impl Default for SessionMutationStrategy {
    fn default() -> Self {
        let mut weights = HashMap::new();
        weights.insert(MutationType::BitFlip, 10);
        weights.insert(MutationType::TlvAware, 15);
        weights.insert(MutationType::ArithmeticAdd, 5);
        weights.insert(MutationType::BlockInsert, 3);
        weights.insert(MutationType::BlockDelete, 3);

        Self {
            mutate_entire_sequence: false,
            mutate_single_message: true,
            state_aware: true,
            respect_dependencies: true,
            mutation_weights: weights,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct SessionFuzzerConfig {
    pub mode: SessionMode,
    pub max_messages_per_session: usize,
    pub replay_recorded_sessions: bool,
    pub state_aware_mutation: bool,
    pub strategy: SessionMutationStrategy,
}

impl Default for SessionFuzzerConfig {
    fn default() -> Self {
        Self {
            mode: SessionMode::SingleMessage,
            max_messages_per_session: 10,
            replay_recorded_sessions: true,
            state_aware_mutation: true,
            strategy: SessionMutationStrategy::default(),
        }
    }
}
