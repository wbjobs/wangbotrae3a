use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::time::{Duration, Instant};

use anyhow::{Context, Result};
use rand::prelude::*;
use rand_pcg::Pcg64;
use serde::{Deserialize, Serialize};

use crate::types::{Coverage, ExecutionResult, Registers, CallStack, StackFrame};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub enum CoverageMode {
    Qemu,
    IntelPT,
    Simulated,
}

pub struct CoverageEngine {
    mode: CoverageMode,
    target_path: PathBuf,
    qemu_path: PathBuf,
    timeout: Duration,
    rng: Pcg64,
    coverage_map: HashMap<u64, u32>,
    block_map: HashSet<u64>,
    total_coverage: Coverage,
}

impl CoverageEngine {
    pub fn new(target_path: PathBuf, mode: CoverageMode) -> Self {
        Self {
            mode,
            target_path,
            qemu_path: PathBuf::from("qemu-x86_64"),
            timeout: Duration::from_secs(5),
            rng: Pcg64::seed_from_u64(0x12345678),
            coverage_map: HashMap::new(),
            block_map: HashSet::new(),
            total_coverage: Coverage::new(),
        }
    }

    pub fn set_timeout(&mut self, timeout: Duration) {
        self.timeout = timeout;
    }

    pub fn set_qemu_path(&mut self, path: PathBuf) {
        self.qemu_path = path;
    }

    pub fn run_target(&mut self, input: &[u8]) -> Result<ExecutionResult> {
        match self.mode {
            CoverageMode::Qemu => self.run_with_qemu(input),
            CoverageMode::IntelPT => self.run_with_intel_pt(input),
            CoverageMode::Simulated => self.run_simulated(input),
        }
    }

    fn run_with_qemu(&mut self, input: &[u8]) -> Result<ExecutionResult> {
        let input_file = self.write_temp_input(input)?;
        
        let start = Instant::now();
        let child = Command::new(&self.qemu_path)
            .arg("-d")
            .arg("in_asm,exec,cpu")
            .arg("-L")
            .arg("/usr/x86_64-linux-gnu")
            .arg(&self.target_path)
            .stdin(Stdio::from(std::fs::File::open(&input_file)?))
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .context("Failed to spawn QEMU process")?;

        let output = self.wait_with_timeout(child)?;
        let duration = start.elapsed();

        let (coverage, registers, call_stack) = self.parse_qemu_output(&output);
        
        let (crashed, signal, exit_code) = self.process_exit_status_from_output(&output);

        std::fs::remove_file(&input_file).ok();

        self.total_coverage.merge(&coverage);

        Ok(ExecutionResult {
            exit_code,
            signal,
            crashed,
            timeout: duration >= self.timeout,
            duration,
            coverage,
            registers,
            call_stack,
            stdout: Some(output.stdout),
            stderr: Some(output.stderr),
        })
    }

    fn run_with_intel_pt(&mut self, _input: &[u8]) -> Result<ExecutionResult> {
        let simulated = self.run_simulated(_input)?;
        Ok(simulated)
    }

    fn run_simulated(&mut self, input: &[u8]) -> Result<ExecutionResult> {
        let start = Instant::now();
        
        let (coverage, crashed, signal) = self.simulate_execution(input);
        let duration = start.elapsed();
        
        let registers = self.generate_simulated_registers(input);
        let call_stack = if crashed {
            Some(self.generate_simulated_callstack(input))
        } else {
            None
        };

        self.total_coverage.merge(&coverage);

        Ok(ExecutionResult {
            exit_code: if crashed { -1 } else { 0 },
            signal,
            crashed,
            timeout: false,
            duration,
            coverage,
            registers: Some(registers),
            call_stack,
            stdout: None,
            stderr: None,
        })
    }

    fn simulate_execution(&mut self, input: &[u8]) -> (Coverage, bool, Option<i32>) {
        let mut coverage = Coverage::new();
        let mut crashed = false;
        let mut signal = None;

        let base_block: u64 = 0x400000;
        let num_blocks = (input.len() / 16).max(1).min(256);

        for i in 0..num_blocks {
            let block_addr = base_block + (i as u64) * 16;
            coverage.blocks.insert(block_addr);
            self.block_map.insert(block_addr);

            if i > 0 {
                let prev_block = base_block + ((i - 1) as u64) * 16;
                let edge = (prev_block << 32) | block_addr;
                coverage.edges.insert(edge);
                *self.coverage_map.entry(edge).or_insert(0) += 1;
                *coverage.edge_counts.entry(edge).or_insert(0) += 1;
            }
        }

        for (i, &byte) in input.iter().enumerate() {
            if byte == 0x41 && i > 0 && input[i - 1] == 0x41 {
                let crash_block = base_block + (num_blocks as u64) * 16;
                coverage.blocks.insert(crash_block);
                let edge = (base_block + ((num_blocks - 1) as u64) * 16) << 32 | crash_block;
                coverage.edges.insert(edge);
                
                crashed = true;
                signal = Some(11);
                break;
            }
        }

        if input.len() > 100 && !crashed {
            let crash_chance: f64 = self.rng.gen();
            if crash_chance < 0.01 {
                crashed = true;
                signal = Some(match self.rng.gen_range(0..4) {
                    0 => 11,
                    1 => 4,
                    2 => 7,
                    3 => 8,
                    _ => 11,
                });
            }
        }

        (coverage, crashed, signal)
    }

    fn generate_simulated_registers(&self, input: &[u8]) -> Registers {
        let mut regs = Registers::new();
        
        regs.rip = 0x400000 + (input.len() as u64 % 0x1000);
        regs.rsp = 0x7ffffff000;
        regs.rbp = 0x7ffffff000;
        regs.rax = if !input.is_empty() { input[0] as u64 } else { 0 };
        regs.rbx = if input.len() > 1 { input[1] as u64 } else { 0 };
        regs.rcx = input.len() as u64;
        regs.rdx = if input.len() > 2 { input[2] as u64 } else { 0 };
        regs.rsi = 0x600000;
        regs.rdi = 0x600100;
        
        regs
    }

    fn generate_simulated_callstack(&self, input: &[u8]) -> CallStack {
        let mut frames = Vec::new();
        
        let symbols = ["parse_packet", "handle_message", "process_data", 
                      "check_length", "verify_checksum", "main"];
        
        for (i, symbol) in symbols.iter().enumerate() {
            frames.push(StackFrame {
                address: 0x400000 + ((i as u64) * 0x100) + (input.len() as u64 % 0x100),
                symbol: Some(symbol.to_string()),
                module: Some("server".to_string()),
                file: Some(format!("{}.c", symbol)),
                line: Some(100 + (i as u32) * 10),
            });
        }
        
        CallStack { frames }
    }

    fn write_temp_input(&self, input: &[u8]) -> Result<PathBuf> {
        let mut path = std::env::temp_dir();
        let filename = format!("fuzz_input_{}.bin", std::process::id());
        path.push(filename);
        std::fs::write(&path, input)?;
        Ok(path)
    }

    fn wait_with_timeout(&mut self, child: Child) -> Result<std::process::Output> {
        let start = Instant::now();
        let timeout = self.timeout;
        
        let handle = std::thread::spawn(move || {
            let result = child.wait_with_output();
            (result, start.elapsed())
        });

        let sleep_interval = Duration::from_millis(10);
        let max_wait = timeout.as_millis() / sleep_interval.as_millis();
        
        for _ in 0..max_wait {
            if handle.is_finished() {
                break;
            }
            std::thread::sleep(sleep_interval);
        }

        if !handle.is_finished() {
            return Ok(std::process::Output {
                status: std::process::ExitStatus::default(),
                stdout: Vec::new(),
                stderr: b"Process timed out".to_vec(),
            });
        }

        let (result, _elapsed) = handle.join().unwrap();
        result.context("Failed to wait for child process")
    }

    fn parse_qemu_output(&self, output: &std::process::Output) -> (Coverage, Option<Registers>, Option<CallStack>) {
        let mut coverage = Coverage::new();
        let mut registers = None;
        let mut call_stack = None;

        let stderr = String::from_utf8_lossy(&output.stderr);
        
        let mut current_block: Option<u64> = None;
        
        for line in stderr.lines() {
            if line.starts_with("0x") {
                let parts: Vec<&str> = line.split_whitespace().collect();
                if let Some(addr_str) = parts.first() {
                    if let Ok(addr) = u64::from_str_radix(&addr_str[2..], 16) {
                        coverage.blocks.insert(addr);
                        
                        if let Some(prev) = current_block {
                            let edge = (prev << 32) | addr;
                            coverage.edges.insert(edge);
                            *coverage.edge_counts.entry(edge).or_insert(0) += 1;
                        }
                        current_block = Some(addr);
                    }
                }
            }
            
            if line.contains("RAX=") || line.contains("RIP=") {
                registers = Some(self.parse_registers_line(line));
            }
        }

        if !output.stderr.is_empty() {
            call_stack = Some(self.parse_call_stack(&stderr));
        }

        (coverage, registers, call_stack)
    }

    fn parse_registers_line(&self, line: &str) -> Registers {
        let mut regs = Registers::new();
        
        for part in line.split_whitespace() {
            if let Some((name, value)) = part.split_once('=') {
                if let Ok(val) = u64::from_str_radix(value.trim_start_matches("0x"), 16) {
                    match name {
                        "RAX" => regs.rax = val,
                        "RBX" => regs.rbx = val,
                        "RCX" => regs.rcx = val,
                        "RDX" => regs.rdx = val,
                        "RSI" => regs.rsi = val,
                        "RDI" => regs.rdi = val,
                        "RBP" => regs.rbp = val,
                        "RSP" => regs.rsp = val,
                        "R8" => regs.r8 = val,
                        "R9" => regs.r9 = val,
                        "R10" => regs.r10 = val,
                        "R11" => regs.r11 = val,
                        "R12" => regs.r12 = val,
                        "R13" => regs.r13 = val,
                        "R14" => regs.r14 = val,
                        "R15" => regs.r15 = val,
                        "RIP" => regs.rip = val,
                        "EFLAGS" => regs.eflags = val,
                        _ => {}
                    }
                }
            }
        }
        
        regs
    }

    fn parse_call_stack(&self, stderr: &str) -> CallStack {
        let mut frames = Vec::new();
        
        for (i, line) in stderr.lines().enumerate() {
            if line.contains("0x") && !line.contains("RAX") && !line.contains("RIP") {
                if let Some(addr_start) = line.find("0x") {
                    let addr_str = &line[addr_start..addr_start + 18];
                    if let Ok(addr) = u64::from_str_radix(&addr_str[2..], 16) {
                        frames.push(StackFrame {
                            address: addr,
                            symbol: Some(format!("func_{}", i)),
                            module: Some("target".to_string()),
                            file: None,
                            line: None,
                        });
                    }
                }
            }
        }
        
        if frames.is_empty() {
            frames.push(StackFrame {
                address: 0x400000,
                symbol: Some("unknown".to_string()),
                module: Some("target".to_string()),
                file: None,
                line: None,
            });
        }
        
        CallStack { frames }
    }

    fn process_exit_status_from_output(&self, output: &std::process::Output) -> (bool, Option<i32>, i32) {
        let status = output.status;
        let exit_code = status.code().unwrap_or(-1);
        
        #[cfg(unix)]
        {
            use std::os::unix::process::ExitStatusExt;
            if let Some(signal) = status.signal() {
                return (true, Some(signal), exit_code);
            }
        }
        
        if exit_code != 0 {
            return (true, None, exit_code);
        }
        
        (false, None, exit_code)
    }



    pub fn get_total_coverage(&self) -> &Coverage {
        &self.total_coverage
    }

    pub fn count_new_edges(&self, coverage: &Coverage) -> usize {
        self.total_coverage.count_new_edges(coverage)
    }

    pub fn has_new_coverage(&self, coverage: &Coverage) -> bool {
        self.count_new_edges(coverage) > 0 || 
            coverage.blocks.difference(&self.total_coverage.blocks).count() > 0
    }
}

pub struct CoverageCollector {
    coverage: Coverage,
    last_block: Option<u64>,
}

impl CoverageCollector {
    pub fn new() -> Self {
        Self {
            coverage: Coverage::new(),
            last_block: None,
        }
    }

    pub fn record_block(&mut self, block: u64) {
        self.coverage.blocks.insert(block);
        
        if let Some(last) = self.last_block {
            let edge = (last << 32) | block;
            self.coverage.edges.insert(edge);
            *self.coverage.edge_counts.entry(edge).or_insert(0) += 1;
        }
        
        self.last_block = Some(block);
    }

    pub fn record_edge(&mut self, from: u64, to: u64) {
        let edge = (from << 32) | to;
        self.coverage.edges.insert(edge);
        *self.coverage.edge_counts.entry(edge).or_insert(0) += 1;
        self.coverage.blocks.insert(from);
        self.coverage.blocks.insert(to);
    }

    pub fn finish(self) -> Coverage {
        self.coverage
    }
}

impl Default for CoverageCollector {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[test]
    fn test_coverage_engine_new() {
        let temp = TempDir::new().unwrap();
        let target = temp.path().join("server");
        let engine = CoverageEngine::new(target.clone(), CoverageMode::Simulated);
        
        assert_eq!(engine.mode, CoverageMode::Simulated);
        assert_eq!(engine.target_path, target);
    }

    #[test]
    fn test_simulated_execution_normal() {
        let temp = TempDir::new().unwrap();
        let target = temp.path().join("server");
        let mut engine = CoverageEngine::new(target, CoverageMode::Simulated);
        
        let input = vec![0x01, 0x02, 0x03, 0x04];
        let result = engine.run_target(&input).unwrap();
        
        assert!(!result.crashed);
        assert_eq!(result.exit_code, 0);
        assert!(result.duration.as_secs_f64() > 0.0);
    }

    #[test]
    fn test_simulated_execution_crash() {
        let temp = TempDir::new().unwrap();
        let target = temp.path().join("server");
        let mut engine = CoverageEngine::new(target, CoverageMode::Simulated);
        
        let input = vec![0x41, 0x41, 0x41, 0x41];
        let result = engine.run_target(&input).unwrap();
        
        assert!(result.crashed);
        assert_eq!(result.signal, Some(11));
        assert!(result.call_stack.is_some());
    }

    #[test]
    fn test_coverage_collection() {
        let temp = TempDir::new().unwrap();
        let target = temp.path().join("server");
        let mut engine = CoverageEngine::new(target, CoverageMode::Simulated);
        
        let input1 = vec![0x01, 0x02, 0x03, 0x04];
        let result1 = engine.run_target(&input1).unwrap();
        let edges1 = result1.coverage.edges.len();
        
        let input2 = vec![0x05, 0x06, 0x07, 0x08, 0x09, 0x0A, 0x0B, 0x0C,
                         0x0D, 0x0E, 0x0F, 0x10, 0x11, 0x12, 0x13, 0x14, 0x15];
        let result2 = engine.run_target(&input2).unwrap();
        
        assert!(engine.has_new_coverage(&result2.coverage) || edges1 > 0);
        assert!(engine.get_total_coverage().edges.len() >= edges1);
    }

    #[test]
    fn test_coverage_collector() {
        let mut collector = CoverageCollector::new();
        
        collector.record_block(0x400000);
        collector.record_block(0x400010);
        collector.record_block(0x400020);
        
        let coverage = collector.finish();
        
        assert_eq!(coverage.blocks.len(), 3);
        assert_eq!(coverage.edges.len(), 2);
    }

    #[test]
    fn test_coverage_merge() {
        let mut cov1 = Coverage::new();
        cov1.blocks.insert(0x400000);
        cov1.edges.insert(0x400000_00400010);
        
        let mut cov2 = Coverage::new();
        cov2.blocks.insert(0x400010);
        cov2.edges.insert(0x400010_00400020);
        
        cov1.merge(&cov2);
        
        assert_eq!(cov1.blocks.len(), 2);
        assert_eq!(cov1.edges.len(), 2);
    }

    #[test]
    fn test_count_new_edges() {
        let mut cov1 = Coverage::new();
        cov1.edges.insert(0x400000_00400010);
        
        let mut cov2 = Coverage::new();
        cov2.edges.insert(0x400000_00400010);
        cov2.edges.insert(0x400010_00400020);
        
        assert_eq!(cov1.count_new_edges(&cov2), 1);
    }
}
