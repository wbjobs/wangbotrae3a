use std::fs;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use anyhow::Result;
use indicatif::{ProgressBar, ProgressStyle};
use rand::prelude::*;
use rand_pcg::Pcg64;

use sha2::Digest;
use crate::coverage::{CoverageEngine, CoverageMode};
use crate::crash::CrashAnalyzer;
use crate::mutator::Mutator;
use crate::seed::SeedGenerator;
use crate::statemachine::StateMachineInferrer;
use crate::types::{FuzzerStats, MutationType, Seed, TestCase, ExecutionResult, CrashInfo, CrashType, Coverage, Message, MessageSequence, SessionFuzzerConfig, SessionMode, SessionResult};
use crate::session::{SessionManager, SessionExecutor, StateAwareMutator, MessageDependencyTracker};

pub struct Fuzzer {
    target_path: PathBuf,
    input_dir: PathBuf,
    output_dir: PathBuf,
    workers: usize,
    timeout: Duration,
    mode: CoverageMode,
    
    seeds: Vec<Seed>,
    seed_queue: Vec<Seed>,
    
    coverage_engine: CoverageEngine,
    mutator: Mutator,
    seed_generator: SeedGenerator,
    crash_analyzer: CrashAnalyzer,
    state_machine_inferrer: Option<StateMachineInferrer>,
    
    stats: FuzzerStats,
    start_time: Instant,
    
    rng: Pcg64,
    
    total_coverage: Coverage,

    session_manager: Option<SessionManager>,
    session_executor: Option<SessionExecutor>,
    state_aware_mutator: Option<StateAwareMutator>,
    #[allow(dead_code)]
    dependency_tracker: MessageDependencyTracker,
    session_config: SessionFuzzerConfig,
}

impl Fuzzer {
    pub fn new(
        target_path: PathBuf,
        input_dir: PathBuf,
        output_dir: PathBuf,
        workers: usize,
        mode: CoverageMode,
    ) -> Result<Self> {
        let timeout = Duration::from_secs(5);
        
        fs::create_dir_all(&output_dir)?;
        let crashes_dir = output_dir.join("crashes");
        let seeds_dir = output_dir.join("seeds");
        let logs_dir = output_dir.join("logs");
        let queue_dir = output_dir.join("queue");
        
        fs::create_dir_all(&crashes_dir)?;
        fs::create_dir_all(&seeds_dir)?;
        fs::create_dir_all(&logs_dir)?;
        fs::create_dir_all(&queue_dir)?;

        Ok(Self {
            target_path: target_path.clone(),
            input_dir,
            output_dir: output_dir.clone(),
            workers,
            timeout,
            mode: mode.clone(),
            
            seeds: Vec::new(),
            seed_queue: Vec::new(),
            
            coverage_engine: CoverageEngine::new(target_path, mode),
            mutator: Mutator::new(0x12345678),
            seed_generator: SeedGenerator::new(seeds_dir),
            crash_analyzer: CrashAnalyzer::new(crashes_dir),
            state_machine_inferrer: Some(StateMachineInferrer::new(logs_dir)),
            
            stats: FuzzerStats::default(),
            start_time: Instant::now(),
            
            rng: Pcg64::seed_from_u64(0x87654321),
            
            total_coverage: Coverage::new(),

            session_manager: None,
            session_executor: None,
            state_aware_mutator: None,
            dependency_tracker: MessageDependencyTracker::new(),
            session_config: SessionFuzzerConfig::default(),
        })
    }

    pub fn enable_session_mode(&mut self) {
        self.session_config.mode = SessionMode::MessageSequence;
        self.session_manager = Some(SessionManager::new(self.output_dir.clone(), 0xABCDEF));
        self.session_executor = Some(SessionExecutor::new(self.timeout));
        self.state_aware_mutator = Some(StateAwareMutator::new(0x123456));
    }

    pub fn set_session_config(&mut self, config: SessionFuzzerConfig) {
        self.session_config = config;
        if self.session_config.mode != SessionMode::SingleMessage {
            self.enable_session_mode();
        }
    }

    pub fn add_message_sequence(&mut self, sequence: MessageSequence) {
        if let Some(ref mut manager) = self.session_manager {
            manager.add_session(sequence);
        }
    }

    pub fn session_manager(&self) -> Option<&SessionManager> {
        self.session_manager.as_ref()
    }

    pub fn session_manager_mut(&mut self) -> Option<&mut SessionManager> {
        self.session_manager.as_mut()
    }

    pub fn run_session_fuzzing(&mut self, max_iterations: Option<u64>) -> Result<()> {
        if self.session_config.mode == SessionMode::SingleMessage {
            return self.run(max_iterations);
        }

        println!("[*] 启动会话模式模糊测试...");
        println!("[*] 会话模式: {:?}", self.session_config.mode);

        if let Some(ref mut manager) = self.session_manager {
            manager.load_recorded_sessions()?;
            let recorded = manager.get_recorded_sessions_as_seeds();
            for seq in recorded {
                manager.add_session(seq);
            }
            println!("[+] 加载了 {} 个会话种子", manager.get_session_count());
        }

        let pb = ProgressBar::new(max_iterations.unwrap_or(u64::MAX));
        pb.set_style(ProgressStyle::default_bar()
            .template("{spinner:.green} [{elapsed_precise}] [{bar:40.cyan/blue}] {pos}/{len} ({eta})")
            .unwrap()
            .progress_chars("#>-"));

        self.start_time = Instant::now();

        loop {
            if let Some(max) = max_iterations {
                if self.stats.total_executions >= max {
                    break;
                }
            }

            let session_result = self.fuzz_single_session()?;
            self.stats.total_executions += 1;

            if session_result.crashed {
                self.stats.crashes += 1;
                self.handle_session_crash(&session_result)?;
            }

            pb.inc(1);

            if self.stats.total_executions % 1000 == 0 {
                self.update_stats();
                self.print_stats();
                self.save_state()?;
            }

            if let Some(max) = max_iterations {
                if self.stats.total_executions >= max {
                    break;
                }
            }
        }

        pb.finish_with_message("会话模糊测试完成");
        self.finalize()?;

        Ok(())
    }

    fn fuzz_single_session(&mut self) -> Result<SessionResult> {
        let base_session = if let Some(ref mut manager) = self.session_manager {
            manager.get_random_session()
        } else {
            None
        };

        let session = if let Some(ref base) = base_session {
            if let Some(ref mut mutator) = self.state_aware_mutator {
                mutator.mutate_session(base, None).unwrap_or_else(|| base.clone())
            } else {
                base.clone()
            }
        } else {
            let msg = Message::new(vec![0u8; 16]);
            MessageSequence::from_messages(vec![msg])
        };

        let result = if let Some(ref mut executor) = self.session_executor {
            executor.execute_session(&session, &mut self.coverage_engine)
        } else {
            let mut temp_executor = SessionExecutor::new(self.timeout);
            temp_executor.execute_session(&session, &mut self.coverage_engine)
        };

        if result.all_success {
            if let Some(ref mut manager) = self.session_manager {
                manager.add_session(session);
            }
        }

        Ok(result)
    }

    fn handle_session_crash(&mut self, result: &SessionResult) -> Result<()> {
        if let Some(ref crash_info) = result.crash_info {
            let crash_data = if let Some(msg_result) = result.message_results.first() {
                msg_result.response.clone().unwrap_or_default()
            } else {
                Vec::new()
            };

            let test_case = TestCase {
                id: crate::seed::generate_id(&crash_data),
                data: crash_data,
                parent_seed_id: "session_crash".to_string(),
                mutation_type: Some(MutationType::TlvAware),
                execution_result: None,
            };

            let exec_result = ExecutionResult {
                exit_code: -1,
                signal: Some(11),
                crashed: true,
                timeout: false,
                duration: Duration::from_secs(0),
                coverage: result.coverage.clone().unwrap_or_default(),
                registers: None,
                call_stack: Some(crash_info.call_stack.clone()),
                stdout: None,
                stderr: None,
            };

            self.handle_crash(&test_case, &exec_result)?;
        }

        Ok(())
    }

    pub fn initialize(&mut self) -> Result<()> {
        println!("[*] 初始化模糊测试...");
        println!("[*] 目标程序: {:?}", self.target_path);
        println!("[*] 输入目录: {:?}", self.input_dir);
        println!("[*] 输出目录: {:?}", self.output_dir);
        println!("[*] 工作线程: {}", self.workers);
        println!("[*] 覆盖率模式: {:?}", self.mode);

        let loaded_seeds = self.seed_generator.load_seeds(&self.input_dir)?;
        println!("[+] 加载了 {} 个种子", loaded_seeds.len());

        self.seeds.extend(loaded_seeds.clone());
        self.seed_queue.extend(loaded_seeds);

        for seed in &self.seeds {
            self.stats.seeds += 1;
            let result = self.coverage_engine.run_target(&seed.data)?;
            self.total_coverage.merge(&result.coverage);
            
            if let Some(regs) = &result.registers {
                if let Some(inferrer) = &mut self.state_machine_inferrer {
                    inferrer.record_execution(&seed.data, &result.coverage, regs);
                }
            }
        }

        self.stats.edges_found = self.total_coverage.edges.len();
        self.stats.blocks_found = self.total_coverage.blocks.len();

        println!("[+] 初始覆盖率: {} 边, {} 块", self.stats.edges_found, self.stats.blocks_found);

        Ok(())
    }

    pub fn run(&mut self, max_iterations: Option<u64>) -> Result<()> {
        println!("[*] 开始模糊测试...");
        
        let pb = ProgressBar::new(max_iterations.unwrap_or(u64::MAX));
        pb.set_style(ProgressStyle::default_bar()
            .template("{spinner:.green} [{elapsed_precise}] [{bar:40.cyan/blue}] {pos}/{len} ({eta})")
            .unwrap()
            .progress_chars("#>-"));

        self.start_time = Instant::now();

        loop {
            if let Some(max) = max_iterations {
                if self.stats.total_executions >= max {
                    break;
                }
            }

            if self.seed_queue.is_empty() {
                if self.seeds.is_empty() {
                    println!("[!] 没有可用的种子，生成初始种子...");
                    let mut data = vec![0u8; 16];
                    self.rng.fill_bytes(&mut data);
                    let seed = self.seed_generator.generate_generated_seed(data, None);
                    self.seed_generator.save_seed(&seed)?;
                    self.seeds.push(seed.clone());
                    self.seed_queue.push(seed);
                } else {
                    let idx = self.rng.gen_range(0..self.seeds.len());
                    self.seed_queue.push(self.seeds[idx].clone());
                }
            }

            let seed = self.seed_queue.remove(0);
            
            let num_mutations = self.rng.gen_range(1..=5);
            for _ in 0..num_mutations {
                let test_case = self.generate_test_case(&seed)?;
                self.execute_test_case(test_case)?;
                
                pb.inc(1);
                
                if self.stats.total_executions % 1000 == 0 {
                    self.update_stats();
                    self.print_stats();
                    self.save_state()?;
                }

                if let Some(max) = max_iterations {
                    if self.stats.total_executions >= max {
                        break;
                    }
                }
            }
        }

        pb.finish_with_message("模糊测试完成");

        self.finalize()?;
        
        Ok(())
    }

    fn generate_test_case(&mut self, seed: &Seed) -> Result<TestCase> {
        let use_splice = self.rng.gen_bool(0.1) && self.seeds.len() > 1;
        
        let (data, mutation_type) = if use_splice {
            let other_idx = loop {
                let idx = self.rng.gen_range(0..self.seeds.len());
                if self.seeds[idx].id != seed.id {
                    break idx;
                }
            };
            let other = &self.seeds[other_idx];
            let (d, _) = self.mutator.splice(&seed.data, &other.data);
            (d, MutationType::Splice { other_seed_id: other.id.clone() })
        } else {
            self.mutator.mutate(&seed.data)
        };

        let id = crate::seed::generate_id(&data);
        
        Ok(TestCase {
            id,
            data,
            parent_seed_id: seed.id.clone(),
            mutation_type: Some(mutation_type),
            execution_result: None,
        })
    }

    fn execute_test_case(&mut self, test_case: TestCase) -> Result<()> {
        let result = self.coverage_engine.run_target(&test_case.data)?;
        
        self.stats.total_executions += 1;
        
        if result.timeout {
            self.stats.timeouts += 1;
        }

        if result.crashed {
            self.stats.crashes += 1;
            self.handle_crash(&test_case, &result)?;
        }

        let new_edges = self.total_coverage.count_new_edges(&result.coverage);
        let has_new_coverage = new_edges > 0 || 
            result.coverage.blocks.difference(&self.total_coverage.blocks).count() > 0;

        if has_new_coverage {
            self.total_coverage.merge(&result.coverage);
            self.stats.edges_found = self.total_coverage.edges.len();
            self.stats.blocks_found = self.total_coverage.blocks.len();

            let mut new_seed = self.seed_generator.generate_generated_seed(
                test_case.data.clone(),
                Some(test_case.parent_seed_id.clone()),
            );
            new_seed.fitness = new_edges as f64;
            
            self.seed_generator.save_seed(&new_seed)?;
            self.seeds.push(new_seed.clone());
            self.seed_queue.push(new_seed);
            self.stats.seeds += 1;
        }

        if let Some(regs) = &result.registers {
            if let Some(inferrer) = &mut self.state_machine_inferrer {
                inferrer.record_execution(&test_case.data, &result.coverage, regs);
            }
        }

        Ok(())
    }

    fn handle_crash(&mut self, test_case: &TestCase, result: &ExecutionResult) -> Result<()> {
        let crash_type = if let Some(signal) = result.signal {
            CrashType::from_signal(signal)
        } else if result.timeout {
            CrashType::Timeout
        } else {
            CrashType::Unknown { signal: 0 }
        };

        let registers = result.registers.clone().unwrap_or_default();
        let call_stack = result.call_stack.clone().unwrap_or(crate::types::CallStack { frames: Vec::new() });

        let crash = self.crash_analyzer.classify_crash(
            test_case.data.clone(),
            crash_type,
            registers,
            call_stack,
            result.coverage.clone(),
            Some(test_case.parent_seed_id.clone()),
        );

        if !crash.is_duplicate {
            self.stats.unique_crashes += 1;
            println!("[!] 发现新崩溃! ID: {}, 类型: {:?}", crash.id, crash.crash_type);
            
            self.crash_analyzer.save_crash(&crash)?;
        } else {
            println!("[ ] 重复崩溃: {}", crash.duplicate_of.as_ref().unwrap_or(&String::new()));
        }

        self.crash_analyzer.add_crash(crash);

        Ok(())
    }

    fn update_stats(&mut self) {
        let elapsed = self.start_time.elapsed();
        self.stats.running_time = elapsed;
        self.stats.execs_per_sec = if elapsed.as_secs_f64() > 0.0 {
            self.stats.total_executions as f64 / elapsed.as_secs_f64()
        } else {
            0.0
        };
    }

    fn print_stats(&self) {
        println!();
        println!("=== 模糊测试统计 ===");
        println!("总执行次数: {}", self.stats.total_executions);
        println!("执行速度: {:.2} /秒", self.stats.execs_per_sec);
        println!("运行时间: {:?}", self.stats.running_time);
        println!("崩溃数: {} (唯一: {})", self.stats.crashes, self.stats.unique_crashes);
        println!("超时数: {}", self.stats.timeouts);
        println!("种子数: {}", self.stats.seeds);
        println!("覆盖率: {} 边, {} 块", self.stats.edges_found, self.stats.blocks_found);
        println!("====================");
        println!();
    }

    fn save_state(&self) -> Result<()> {
        let stats_json = serde_json::to_string_pretty(&self.stats)?;
        fs::write(self.output_dir.join("stats.json"), stats_json)?;

        let coverage_json = serde_json::to_string_pretty(&self.total_coverage)?;
        fs::write(self.output_dir.join("coverage.json"), coverage_json)?;

        let seeds_ids: Vec<String> = self.seeds.iter().map(|s| s.id.clone()).collect();
        let seeds_json = serde_json::to_string_pretty(&seeds_ids)?;
        fs::write(self.output_dir.join("seeds.json"), seeds_json)?;

        if let Some(inferrer) = &self.state_machine_inferrer {
            inferrer.export_dot(&self.output_dir.join("fsm.dot"))?;
        }

        Ok(())
    }

    fn finalize(&mut self) -> Result<()> {
        self.update_stats();
        self.print_stats();
        self.save_state()?;
        self.crash_analyzer.save_summary()?;

        println!();
        println!("[+] 模糊测试完成!");
        println!("[+] 总崩溃: {}, 唯一崩溃: {}", self.stats.crashes, self.stats.unique_crashes);
        println!("[+] 结果保存在: {:?}", self.output_dir);

        Ok(())
    }

    pub fn run_with_workers(&mut self, max_iterations: Option<u64>) -> Result<()> {
        if self.workers == 1 {
            return self.run(max_iterations);
        }

        println!("[*] 使用 {} 个工作线程", self.workers);
        println!("[*] 注意: 多线程模式当前使用模拟执行以确保兼容性");

        let shared_seeds = Arc::new(Mutex::new(self.seeds.clone()));
        let shared_queue = Arc::new(Mutex::new(self.seed_queue.clone()));
        let shared_stats = Arc::new(Mutex::new(self.stats.clone()));
        let shared_crashes = Arc::new(Mutex::new(Vec::<CrashInfo>::new()));
        let shared_coverage = Arc::new(Mutex::new(self.total_coverage.clone()));

        let mut handles = Vec::new();

        for worker_id in 0..self.workers {
            let target = self.target_path.clone();
            let mode = self.mode.clone();
            let seeds = Arc::clone(&shared_seeds);
            let queue = Arc::clone(&shared_queue);
            let stats = Arc::clone(&shared_stats);
            let crashes = Arc::clone(&shared_crashes);
            let coverage = Arc::clone(&shared_coverage);
            let _output = self.output_dir.clone();
            let timeout = self.timeout;
            let seed_val = 0x12345678 + worker_id as u64;

            let handle = std::thread::spawn(move || -> Result<()> {
                let mut engine = CoverageEngine::new(target, mode);
                engine.set_timeout(timeout);
                let mut mutator = Mutator::new(seed_val);
                let mut rng = Pcg64::seed_from_u64(seed_val);

                loop {
                    let seed = {
                        let mut q = queue.lock().unwrap();
                        if q.is_empty() {
                            let s = seeds.lock().unwrap();
                            if s.is_empty() {
                                continue;
                            }
                            let idx = rng.gen_range(0..s.len());
                            s[idx].clone()
                        } else {
                            q.remove(0)
                        }
                    };

                    let (data, _mutation_type) = if rng.gen_bool(0.1) {
                        let s = seeds.lock().unwrap();
                        if s.len() > 1 {
                            let other_idx = loop {
                                let idx = rng.gen_range(0..s.len());
                                if s[idx].id != seed.id {
                                    break idx;
                                }
                            };
                            let (d, _) = mutator.splice(&seed.data, &s[other_idx].data);
                            (d, MutationType::Splice { other_seed_id: s[other_idx].id.clone() })
                        } else {
                            mutator.mutate(&seed.data)
                        }
                    } else {
                        mutator.mutate(&seed.data)
                    };

                    let result = engine.run_target(&data)?;

                    let mut s = stats.lock().unwrap();
                    s.total_executions += 1;
                    if result.crashed {
                        s.crashes += 1;
                    }
                    if result.timeout {
                        s.timeouts += 1;
                    }
                    drop(s);

                    let mut cov = coverage.lock().unwrap();
                    let new_edges = cov.count_new_edges(&result.coverage);
                    let has_new = new_edges > 0 || 
                        result.coverage.blocks.difference(&cov.blocks).count() > 0;
                    
                    if has_new {
                        cov.merge(&result.coverage);
                        let mut s = stats.lock().unwrap();
                        s.edges_found = cov.edges.len();
                        s.blocks_found = cov.blocks.len();
                        s.seeds += 1;
                        drop(s);

                        let mut sg = seeds.lock().unwrap();
                        let mut sq = queue.lock().unwrap();
                        
                        let mut hasher = sha2::Sha256::new();
                        hasher.update(&data);
                        hasher.update(std::time::SystemTime::now()
                            .duration_since(std::time::SystemTime::UNIX_EPOCH)
                            .unwrap()
                            .as_nanos()
                            .to_le_bytes());
                        let hash = hasher.finalize();
                        let id = hex::encode(&hash[..16]);

                        let new_seed = crate::types::Seed {
                            id,
                            data: data.clone(),
                            metadata: crate::types::SeedMetadata {
                                source: crate::types::SeedSource::Generated { 
                                    parent_id: Some(seed.id.clone()) 
                                },
                                protocol: None,
                                message_type: None,
                                timestamp: chrono::Utc::now(),
                                tags: std::collections::HashSet::new(),
                            },
                            fitness: new_edges as f64,
                        };
                        
                        sg.push(new_seed.clone());
                        sq.push(new_seed);
                    }

                    if result.crashed {
                        let crash_type = if let Some(signal) = result.signal {
                            CrashType::from_signal(signal)
                        } else if result.timeout {
                            CrashType::Timeout
                        } else {
                            CrashType::Unknown { signal: 0 }
                        };

                        let registers = result.registers.clone().unwrap_or_default();
                        let call_stack = result.call_stack.clone().unwrap_or(crate::types::CallStack { frames: Vec::new() });

                        let mut hasher = sha2::Sha256::new();
                        hasher.update(&data);
                        hasher.update(call_stack.hash().to_le_bytes());
                        let id_hash = hasher.finalize();
                        let id = hex::encode(&id_hash[..16]);

                        let crash = CrashInfo {
                            id,
                            input_data: data.clone(),
                            hash: call_stack.hash(),
                            crash_type,
                            registers,
                            call_stack,
                            coverage: result.coverage.clone(),
                            timestamp: chrono::Utc::now(),
                            parent_seed_id: Some(seed.id.clone()),
                            is_duplicate: false,
                            duplicate_of: None,
                        };

                        let mut c = crashes.lock().unwrap();
                        c.push(crash);
                    }

                    if let Some(max) = max_iterations {
                        let s = stats.lock().unwrap();
                        if s.total_executions >= max {
                            return Ok(());
                        }
                    }
                }
            });

            handles.push(handle);
        }

        for handle in handles {
            handle.join().unwrap()?;
        }

        let crashes = shared_crashes.lock().unwrap();
        for crash in &*crashes {
            let classified = self.crash_analyzer.classify_crash(
                crash.input_data.clone(),
                crash.crash_type.clone(),
                crash.registers.clone(),
                crash.call_stack.clone(),
                crash.coverage.clone(),
                crash.parent_seed_id.clone(),
            );
            self.crash_analyzer.add_crash(classified);
        }

        self.stats = shared_stats.lock().unwrap().clone();
        self.total_coverage = shared_coverage.lock().unwrap().clone();
        self.seeds = shared_seeds.lock().unwrap().clone();
        self.seed_queue = shared_queue.lock().unwrap().clone();

        self.finalize()?;

        Ok(())
    }

    pub fn stats(&self) -> &FuzzerStats {
        &self.stats
    }

    pub fn seeds(&self) -> &[Seed] {
        &self.seeds
    }

    pub fn coverage(&self) -> &Coverage {
        &self.total_coverage
    }

    pub fn set_timeout(&mut self, timeout: Duration) {
        self.timeout = timeout;
        self.coverage_engine.set_timeout(timeout);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[test]
    fn test_fuzzer_new() {
        let temp = TempDir::new().unwrap();
        let target = temp.path().join("server");
        let input = temp.path().join("seeds");
        let output = temp.path().join("output");
        
        fs::create_dir_all(&input).unwrap();
        
        let fuzzer = Fuzzer::new(
            target.clone(),
            input.clone(),
            output.clone(),
            1,
            CoverageMode::Simulated,
        ).unwrap();

        assert_eq!(fuzzer.target_path, target);
        assert_eq!(fuzzer.input_dir, input);
        assert_eq!(fuzzer.output_dir, output);
        assert_eq!(fuzzer.workers, 1);
    }

    #[test]
    fn test_fuzzer_initialize() {
        let temp = TempDir::new().unwrap();
        let target = temp.path().join("server");
        let input = temp.path().join("seeds");
        let output = temp.path().join("output");
        
        fs::create_dir_all(&input).unwrap();
        
        let seed_data = vec![0x01, 0x02, 0x03, 0x04];
        fs::write(input.join("test1.bin"), &seed_data).unwrap();
        
        let mut fuzzer = Fuzzer::new(
            target,
            input,
            output,
            1,
            CoverageMode::Simulated,
        ).unwrap();

        fuzzer.initialize().unwrap();
        assert_eq!(fuzzer.seeds().len(), 1);
        assert!(fuzzer.stats().edges_found > 0);
    }

    #[test]
    fn test_fuzzer_run_short() {
        let temp = TempDir::new().unwrap();
        let target = temp.path().join("server");
        let input = temp.path().join("seeds");
        let output = temp.path().join("output");
        
        fs::create_dir_all(&input).unwrap();
        
        let seed_data = vec![0x01, 0x02, 0x03, 0x04];
        fs::write(input.join("test1.bin"), &seed_data).unwrap();
        
        let mut fuzzer = Fuzzer::new(
            target,
            input,
            output,
            1,
            CoverageMode::Simulated,
        ).unwrap();

        fuzzer.initialize().unwrap();
        fuzzer.run(Some(100)).unwrap();

        assert!(fuzzer.stats().total_executions >= 100);
    }

    #[test]
    fn test_fuzzer_crash_detection() {
        let temp = TempDir::new().unwrap();
        let target = temp.path().join("server");
        let input = temp.path().join("seeds");
        let output = temp.path().join("output");
        
        fs::create_dir_all(&input).unwrap();
        
        let seed_data = vec![0x41, 0x41, 0x41, 0x41];
        fs::write(input.join("crash.bin"), &seed_data).unwrap();
        
        let mut fuzzer = Fuzzer::new(
            target,
            input,
            output,
            1,
            CoverageMode::Simulated,
        ).unwrap();

        fuzzer.initialize().unwrap();
        fuzzer.run(Some(50)).unwrap();

        assert!(fuzzer.stats().crashes > 0);
    }

    #[test]
    fn test_generate_test_case() {
        let temp = TempDir::new().unwrap();
        let target = temp.path().join("server");
        let input = temp.path().join("seeds");
        let output = temp.path().join("output");
        
        fs::create_dir_all(&input).unwrap();
        
        let seed_data = vec![0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08];
        fs::write(input.join("test1.bin"), &seed_data).unwrap();
        
        let mut fuzzer = Fuzzer::new(
            target,
            input,
            output,
            1,
            CoverageMode::Simulated,
        ).unwrap();

        fuzzer.initialize().unwrap();
        
        let seed = fuzzer.seeds()[0].clone();
        let test_case = fuzzer.generate_test_case(&seed).unwrap();
        
        assert_eq!(test_case.parent_seed_id, seed.id);
        assert!(test_case.mutation_type.is_some());
        assert!(!test_case.data.is_empty());
    }

    #[test]
    fn test_update_stats() {
        let temp = TempDir::new().unwrap();
        let target = temp.path().join("server");
        let input = temp.path().join("seeds");
        let output = temp.path().join("output");
        
        fs::create_dir_all(&input).unwrap();
        
        let mut fuzzer = Fuzzer::new(
            target,
            input,
            output,
            1,
            CoverageMode::Simulated,
        ).unwrap();

        fuzzer.stats.total_executions = 1000;
        fuzzer.start_time = Instant::now() - Duration::from_secs(10);
        fuzzer.update_stats();

        assert!(fuzzer.stats.execs_per_sec > 0.0);
        assert_eq!(fuzzer.stats.running_time.as_secs(), 10);
    }

    #[test]
    fn test_save_state() {
        let temp = TempDir::new().unwrap();
        let target = temp.path().join("server");
        let input = temp.path().join("seeds");
        let output = temp.path().join("output");
        
        fs::create_dir_all(&input).unwrap();
        
        let mut fuzzer = Fuzzer::new(
            target,
            input,
            output.clone(),
            1,
            CoverageMode::Simulated,
        ).unwrap();

        fuzzer.save_state().unwrap();
        
        assert!(output.join("stats.json").exists());
        assert!(output.join("coverage.json").exists());
        assert!(output.join("seeds.json").exists());
    }
}
