use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;

use anyhow::Result;
use chrono::Utc;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::coverage::CoverageEngine;
use crate::types::{CallStack, CrashInfo, CrashType, Coverage, Registers};

pub struct CrashAnalyzer {
    crashes: Vec<CrashInfo>,
    crash_groups: HashMap<u64, Vec<CrashInfo>>,
    output_dir: PathBuf,
}

impl CrashAnalyzer {
    pub fn new(output_dir: PathBuf) -> Self {
        Self {
            crashes: Vec::new(),
            crash_groups: HashMap::new(),
            output_dir,
        }
    }

    pub fn add_crash(&mut self, crash: CrashInfo) {
        let hash = crash.hash;
        self.crash_groups.entry(hash).or_default().push(crash.clone());
        
        self.crashes.push(crash);
    }

    pub fn crashes(&self) -> &[CrashInfo] {
        &self.crashes
    }

    pub fn unique_crashes(&self) -> Vec<&CrashInfo> {
        self.crash_groups
            .values()
            .filter_map(|group| group.first())
            .collect()
    }

    pub fn classify_crash(
        &self,
        input_data: Vec<u8>,
        crash_type: CrashType,
        registers: Registers,
        call_stack: CallStack,
        coverage: Coverage,
        parent_seed_id: Option<String>,
    ) -> CrashInfo {
        let hash = call_stack.hash();
        
        let (is_duplicate, duplicate_of) = if let Some(group) = self.crash_groups.get(&hash) {
            (true, Some(group[0].id.clone()))
        } else {
            (false, None)
        };

        let mut hasher = Sha256::new();
        hasher.update(&input_data);
        hasher.update(hash.to_le_bytes());
        let id_hash = hasher.finalize();
        let id = hex::encode(&id_hash[..16]);

        CrashInfo {
            id,
            input_data,
            hash,
            crash_type,
            registers,
            call_stack,
            coverage,
            timestamp: Utc::now(),
            parent_seed_id,
            is_duplicate,
            duplicate_of,
        }
    }

    pub fn minimize_crash(
        &mut self,
        engine: &mut CoverageEngine,
        crash_data: &[u8],
    ) -> Result<Vec<u8>> {
        let mut minimal = crash_data.to_vec();
        let mut improved = true;
        
        while improved {
            improved = false;
            
            let mut left = 0;
            let mut right = minimal.len();
            
            while left < right {
                let mid = (left + right) / 2;
                
                let test_data = &minimal[..mid].to_vec();
                
                match engine.run_target(&test_data) {
                    Ok(result) if result.crashed => {
                        right = mid;
                        minimal.truncate(mid);
                        improved = true;
                    }
                    _ => {
                        left = mid + 1;
                    }
                }
            }
        }
        
        let mut byte_removed = true;
        while byte_removed && minimal.len() > 1 {
            byte_removed = false;
            for i in (0..minimal.len()).rev() {
                let mut test_data = minimal.clone();
                test_data.remove(i);
                
                match engine.run_target(&test_data) {
                    Ok(result) if result.crashed => {
                        minimal = test_data;
                        byte_removed = true;
                        break;
                    }
                    _ => {}
                }
            }
        }

        Ok(minimal)
    }

    pub fn minimize_crash_with_binary_search(
        &mut self,
        engine: &mut CoverageEngine,
        crash_data: &[u8],
    ) -> Result<Vec<u8>> {
        let mut current = crash_data.to_vec();
        let mut changed = true;

        while changed {
            changed = false;
            let mut best = current.clone();

            for offset in 0..current.len() {
                for length in (1..=current.len() - offset).rev() {
                    let mut test = current.clone();
                    test.drain(offset..offset + length);

                    if test.is_empty() {
                        continue;
                    }

                    if let Ok(result) = engine.run_target(&test) {
                        if result.crashed {
                            best = test;
                            changed = true;
                            break;
                        }
                    }
                }
                if changed {
                    break;
                }
            }

            current = best;
        }

        let mut changed = true;
        while changed {
            changed = false;
            for i in 0..current.len() {
                for bit in 0..8 {
                    let mut test = current.clone();
                    test[i] ^= 1 << bit;
                    
                    if let Ok(result) = engine.run_target(&test) {
                        if result.crashed {
                            current = test;
                            changed = true;
                            break;
                        }
                    }
                }
                if changed {
                    break;
                }
            }
        }

        Ok(current)
    }

    pub fn generate_report(&self, crash: &CrashInfo) -> Result<String> {
        let mut report = String::new();

        report.push_str(&format!("=== 崩溃报告 ===\n"));
        report.push_str(&format!("崩溃ID: {}\n", crash.id));
        report.push_str(&format!("时间戳: {}\n", crash.timestamp));
        report.push_str(&format!("崩溃类型: {:?}\n", crash.crash_type));
        report.push_str(&format!("调用栈哈希: {:016x}\n", crash.hash));
        report.push_str(&format!("重复: {}\n", crash.is_duplicate));
        if let Some(dup_of) = &crash.duplicate_of {
            report.push_str(&format!("重复属于: {}\n", dup_of));
        }
        if let Some(parent) = &crash.parent_seed_id {
            report.push_str(&format!("父种子ID: {}\n", parent));
        }
        report.push_str("\n");

        report.push_str(&format!("=== 输入数据 ===\n"));
        report.push_str(&format!("长度: {} 字节\n", crash.input_data.len()));
        report.push_str(&format!("十六进制: {}\n", hex::encode(&crash.input_data)));
        report.push_str(&format!("ASCII: {}\n", Self::format_ascii(&crash.input_data)));
        report.push_str("\n");

        report.push_str(&format!("=== 寄存器状态 ===\n"));
        report.push_str(&format!("RAX: {:016x}\n", crash.registers.rax));
        report.push_str(&format!("RBX: {:016x}\n", crash.registers.rbx));
        report.push_str(&format!("RCX: {:016x}\n", crash.registers.rcx));
        report.push_str(&format!("RDX: {:016x}\n", crash.registers.rdx));
        report.push_str(&format!("RSI: {:016x}\n", crash.registers.rsi));
        report.push_str(&format!("RDI: {:016x}\n", crash.registers.rdi));
        report.push_str(&format!("RBP: {:016x}\n", crash.registers.rbp));
        report.push_str(&format!("RSP: {:016x}\n", crash.registers.rsp));
        report.push_str(&format!("R8:  {:016x}\n", crash.registers.r8));
        report.push_str(&format!("R9:  {:016x}\n", crash.registers.r9));
        report.push_str(&format!("R10: {:016x}\n", crash.registers.r10));
        report.push_str(&format!("R11: {:016x}\n", crash.registers.r11));
        report.push_str(&format!("R12: {:016x}\n", crash.registers.r12));
        report.push_str(&format!("R13: {:016x}\n", crash.registers.r13));
        report.push_str(&format!("R14: {:016x}\n", crash.registers.r14));
        report.push_str(&format!("R15: {:016x}\n", crash.registers.r15));
        report.push_str(&format!("RIP: {:016x}\n", crash.registers.rip));
        report.push_str(&format!("EFLAGS: {:016x}\n", crash.registers.eflags));
        report.push_str("\n");

        report.push_str(&format!("=== 调用栈 ===\n"));
        for (i, frame) in crash.call_stack.frames.iter().enumerate() {
            let symbol = frame.symbol.as_deref().unwrap_or("unknown");
            let module = frame.module.as_deref().unwrap_or("unknown");
            let file_info = match (&frame.file, frame.line) {
                (Some(file), Some(line)) => format!("{}:{}", file, line),
                (Some(file), None) => file.clone(),
                _ => String::from("unknown"),
            };
            report.push_str(&format!(
                "#{}  {:016x} {} ({}) [{}]\n",
                i, frame.address, symbol, module, file_info
            ));
        }
        report.push_str("\n");

        report.push_str(&format!("=== 覆盖率信息 ===\n"));
        report.push_str(&format!("发现的边数: {}\n", crash.coverage.edges.len()));
        report.push_str(&format!("发现的块数: {}\n", crash.coverage.blocks.len()));
        report.push_str("\n");

        let top_edges = crash.coverage.edge_counts.iter()
            .take(10)
            .collect::<Vec<_>>();
        report.push_str(&format!("TOP 10 执行最多的边:\n"));
        for (edge, count) in top_edges {
            report.push_str(&format!("  {:016x}: {}\n", edge, count));
        }

        Ok(report)
    }

    pub fn save_crash(&self, crash: &CrashInfo) -> Result<()> {
        fs::create_dir_all(&self.output_dir)?;

        let crash_dir = self.output_dir.join(&crash.id);
        fs::create_dir_all(&crash_dir)?;

        fs::write(
            crash_dir.join("crash.bin"),
            &crash.input_data,
        )?;

        let report = self.generate_report(crash)?;
        fs::write(crash_dir.join("report.txt"), report)?;

        let json = serde_json::to_string_pretty(crash)?;
        fs::write(crash_dir.join("crash.json"), json)?;

        Ok(())
    }

    pub fn save_summary(&self) -> Result<()> {
        fs::create_dir_all(&self.output_dir)?;

        let mut summary = String::new();
        summary.push_str(&format!("=== 崩溃分析摘要 ===\n"));
        summary.push_str(&format!("总崩溃数: {}\n", self.crashes.len()));
        summary.push_str(&format!("唯一崩溃数: {}\n", self.unique_crashes().len()));
        summary.push_str("\n");

        let mut type_counts: HashMap<&CrashType, usize> = HashMap::new();
        for crash in &self.crashes {
            *type_counts.entry(&crash.crash_type).or_insert(0) += 1;
        }

        summary.push_str(&format!("崩溃类型统计:\n"));
        for (ctype, count) in &type_counts {
            summary.push_str(&format!("  {:?}: {}\n", ctype, count));
        }
        summary.push_str("\n");

        summary.push_str(&format!("唯一崩溃列表:\n"));
        for (i, crash) in self.unique_crashes().iter().enumerate() {
            summary.push_str(&format!(
                "{}. {} - {:?} ({})\n",
                i + 1, crash.id, crash.crash_type, crash.timestamp
            ));
        }

        fs::write(self.output_dir.join("summary.txt"), summary)?;

        let stats = CrashStats {
            total_crashes: self.crashes.len(),
            unique_crashes: self.unique_crashes().len(),
            crash_types: type_counts.iter()
                .map(|(k, v)| (format!("{:?}", k), *v))
                .collect(),
            crash_ids: self.crashes.iter().map(|c| c.id.clone()).collect(),
        };

        let json = serde_json::to_string_pretty(&stats)?;
        fs::write(self.output_dir.join("stats.json"), json)?;

        Ok(())
    }

    fn format_ascii(data: &[u8]) -> String {
        data.iter()
            .map(|&b| if b >= 0x20 && b <= 0x7E { b as char } else { '.' })
            .collect()
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CrashStats {
    pub total_crashes: usize,
    pub unique_crashes: usize,
    pub crash_types: HashMap<String, usize>,
    pub crash_ids: Vec<String>,
}

pub fn parse_crash_signal(signal: i32) -> CrashType {
    CrashType::from_signal(signal)
}

pub fn create_crash_from_execution(
    input_data: Vec<u8>,
    signal: Option<i32>,
    registers: Option<Registers>,
    call_stack: Option<CallStack>,
    coverage: Coverage,
    parent_seed_id: Option<String>,
) -> Option<CrashInfo> {
    let signal = signal?;
    let registers = registers.unwrap_or_default();
    let call_stack = call_stack?;

    let crash_type = CrashType::from_signal(signal);
    let hash = call_stack.hash();

    let mut hasher = Sha256::new();
    hasher.update(&input_data);
    hasher.update(hash.to_le_bytes());
    let id_hash = hasher.finalize();
    let id = hex::encode(&id_hash[..16]);

    Some(CrashInfo {
        id,
        input_data,
        hash,
        crash_type,
        registers,
        call_stack,
        coverage,
        timestamp: Utc::now(),
        parent_seed_id,
        is_duplicate: false,
        duplicate_of: None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::coverage::{CoverageEngine, CoverageMode};
    use tempfile::TempDir;

    #[test]
    fn test_crash_analyzer_new() {
        let temp = TempDir::new().unwrap();
        let analyzer = CrashAnalyzer::new(temp.path().to_path_buf());
        assert!(analyzer.crashes().is_empty());
    }

    #[test]
    fn test_classify_crash() {
        let temp = TempDir::new().unwrap();
        let mut analyzer = CrashAnalyzer::new(temp.path().to_path_buf());

        let call_stack = CallStack {
            frames: vec![
                StackFrame {
                    address: 0x400000,
                    symbol: Some("func1".to_string()),
                    module: Some("test".to_string()),
                    file: Some("test.c".to_string()),
                    line: Some(42),
                },
                StackFrame {
                    address: 0x400100,
                    symbol: Some("func2".to_string()),
                    module: Some("test".to_string()),
                    file: Some("test.c".to_string()),
                    line: Some(100),
                },
            ],
        };

        let registers = Registers::new();
        let coverage = Coverage::new();

        let crash = analyzer.classify_crash(
            vec![0x41, 0x41, 0x41, 0x41],
            CrashType::SegmentationFault,
            registers,
            call_stack,
            coverage,
            None,
        );

        assert!(!crash.is_duplicate);
        assert_eq!(crash.input_data.len(), 4);
        assert_eq!(crash.id.len(), 32);
    }

    #[test]
    fn test_generate_report() {
        let temp = TempDir::new().unwrap();
        let analyzer = CrashAnalyzer::new(temp.path().to_path_buf());

        let call_stack = CallStack {
            frames: vec![
                StackFrame {
                    address: 0x400000,
                    symbol: Some("parse_packet".to_string()),
                    module: Some("server".to_string()),
                    file: Some("server.c".to_string()),
                    line: Some(100),
                },
            ],
        };

        let mut registers = Registers::new();
        registers.rip = 0x400000;
        registers.rsp = 0x7ffffff000;

        let mut coverage = Coverage::new();
        coverage.edges.insert(0x400000_00400010);
        coverage.blocks.insert(0x400000);

        let crash = CrashInfo {
            id: "test123".to_string(),
            input_data: vec![0x41, 0x41, 0x41],
            hash: 0xdeadbeef,
            crash_type: CrashType::SegmentationFault,
            registers,
            call_stack,
            coverage,
            timestamp: Utc::now(),
            parent_seed_id: None,
            is_duplicate: false,
            duplicate_of: None,
        };

        let report = analyzer.generate_report(&crash).unwrap();
        assert!(report.contains("=== 崩溃报告 ==="));
        assert!(report.contains("崩溃类型: SegmentationFault"));
        assert!(report.contains("RIP: 0000000000400000"));
        assert!(report.contains("parse_packet"));
    }

    #[test]
    fn test_minimize_crash() {
        let temp = TempDir::new().unwrap();
        let mut analyzer = CrashAnalyzer::new(temp.path().join("crashes").to_path_buf());
        
        let target = temp.path().join("server");
        let mut engine = CoverageEngine::new(target, CoverageMode::Simulated);

        let crash_data = vec![
            0x00, 0x00, 0x00, 0x00, 0x41, 0x41, 0x41, 0x41,
            0x00, 0x00, 0x00, 0x00,
        ];

        let minimal = analyzer.minimize_crash(&mut engine, &crash_data).unwrap();
        assert!(!minimal.is_empty());
        assert!(minimal.len() <= crash_data.len());
    }

    #[test]
    fn test_add_and_classify_duplicates() {
        let temp = TempDir::new().unwrap();
        let mut analyzer = CrashAnalyzer::new(temp.path().to_path_buf());

        let call_stack1 = CallStack {
            frames: vec![StackFrame {
                address: 0x400000,
                symbol: Some("func1".to_string()),
                module: Some("test".to_string()),
                file: None,
                line: None,
            }],
        };

        let call_stack2 = CallStack {
            frames: vec![StackFrame {
                address: 0x400100,
                symbol: Some("func2".to_string()),
                module: Some("test".to_string()),
                file: None,
                line: None,
            }],
        };

        let crash1 = analyzer.classify_crash(
            vec![0x41; 4],
            CrashType::SegmentationFault,
            Registers::new(),
            call_stack1,
            Coverage::new(),
            None,
        );

        let crash2 = analyzer.classify_crash(
            vec![0x41; 8],
            CrashType::SegmentationFault,
            Registers::new(),
            call_stack1.clone(),
            Coverage::new(),
            None,
        );

        let crash3 = analyzer.classify_crash(
            vec![0x42; 4],
            CrashType::SegmentationFault,
            Registers::new(),
            call_stack2,
            Coverage::new(),
            None,
        );

        assert!(!crash1.is_duplicate);
        assert!(crash2.is_duplicate);
        assert!(!crash3.is_duplicate);
    }

    #[test]
    fn test_save_crash() {
        let temp = TempDir::new().unwrap();
        let analyzer = CrashAnalyzer::new(temp.path().join("crashes").to_path_buf());

        let call_stack = CallStack {
            frames: vec![StackFrame {
                address: 0x400000,
                symbol: Some("func".to_string()),
                module: Some("test".to_string()),
                file: Some("test.c".to_string()),
                line: Some(42),
            }],
        };

        let crash = CrashInfo {
            id: "test_crash".to_string(),
            input_data: vec![0x41, 0x41, 0x41],
            hash: 0xdeadbeef,
            crash_type: CrashType::SegmentationFault,
            registers: Registers::new(),
            call_stack,
            coverage: Coverage::new(),
            timestamp: Utc::now(),
            parent_seed_id: None,
            is_duplicate: false,
            duplicate_of: None,
        };

        analyzer.save_crash(&crash).unwrap();

        let crash_dir = temp.path().join("crashes").join("test_crash");
        assert!(crash_dir.exists());
        assert!(crash_dir.join("crash.bin").exists());
        assert!(crash_dir.join("report.txt").exists());
        assert!(crash_dir.join("crash.json").exists());
    }

    #[test]
    fn test_format_ascii() {
        let data = b"Hello, World!";
        let ascii = CrashAnalyzer::format_ascii(data);
        assert_eq!(ascii, "Hello, World!");

        let data = vec![0x00, 0x41, 0x01, 0x42];
        let ascii = CrashAnalyzer::format_ascii(&data);
        assert_eq!(ascii, ".A.B");
    }
}
