use std::path::PathBuf;
use std::time::Duration;

use anyhow::{Context, Result};
use clap::{Parser, Subcommand};

use crate::coverage::{CoverageEngine, CoverageMode};
use crate::crash::CrashAnalyzer;
use crate::fuzzer::Fuzzer;
use crate::seed::SeedGenerator;
use crate::statemachine::StateMachineInferrer;
use crate::types::{Message, MessageSequence, SessionFuzzerConfig, SessionMode};

#[derive(Parser, Debug)]
#[command(
    name = "fuzz",
    version = "0.1.0",
    about = "二进制协议模糊测试与崩溃分析工具",
    long_about = None
)]
pub struct Cli {
    #[command(subcommand)]
    pub command: Commands,

    #[arg(short, long, global = true, default_value_t = false)]
    pub verbose: bool,
}

#[derive(Subcommand, Debug)]
pub enum Commands {
    /// 运行模糊测试
    Run {
        /// 目标程序路径
        #[arg(short, long)]
        target: PathBuf,

        /// 种子输入目录
        #[arg(short, long)]
        input: PathBuf,

        /// 输出目录
        #[arg(short, long, default_value = "output")]
        output: PathBuf,

        /// 工作线程数
        #[arg(short, long, default_value_t = 1)]
        workers: usize,

        /// 最大执行次数
        #[arg(short, long)]
        max_iterations: Option<u64>,

        /// 超时时间（秒）
        #[arg(long, default_value_t = 5)]
        timeout: u64,

        /// 覆盖率模式
        #[arg(long, default_value = "simulated", value_parser = ["qemu", "intelpt", "simulated"])]
        mode: String,
    },

    /// 最小化崩溃输入
    Minimize {
        /// 崩溃输入文件
        #[arg(short, long)]
        crash: PathBuf,

        /// 输出最小化文件
        #[arg(short, long)]
        output: PathBuf,

        /// 目标程序路径
        #[arg(short, long)]
        target: PathBuf,

        /// 覆盖率模式
        #[arg(long, default_value = "simulated", value_parser = ["qemu", "intelpt", "simulated"])]
        mode: String,
    },

    /// 生成协议状态机
    Statemachine {
        /// 日志目录
        #[arg(short, long)]
        session: PathBuf,

        /// 输出DOT文件
        #[arg(short, long)]
        output: PathBuf,
    },

    /// 从PCAP文件生成种子
    SeedGen {
        /// PCAP文件路径
        #[arg(short, long)]
        pcap: Option<PathBuf>,

        /// 样本目录或文件
        #[arg(short, long)]
        samples: Option<PathBuf>,

        /// 输出目录
        #[arg(short, long, default_value = "seeds")]
        output: PathBuf,
    },

    /// 分析崩溃并生成报告
    Analyze {
        /// 崩溃文件目录
        #[arg(short, long)]
        crashes: PathBuf,

        /// 输出目录
        #[arg(short, long, default_value = "analysis")]
        output: PathBuf,
    },

    /// 显示统计信息
    Stats {
        /// 输出目录
        #[arg(short, long, default_value = "output")]
        output: PathBuf,
    },

    /// 会话模式命令组
    Session {
        #[command(subcommand)]
        subcommand: SessionCommands,
    },
}

#[derive(Subcommand, Debug)]
pub enum SessionCommands {
    /// 运行会话模式模糊测试
    Run {
        /// 目标程序路径
        #[arg(short, long)]
        target: PathBuf,

        /// 种子输入目录（包含会话JSON文件）
        #[arg(short, long)]
        input: PathBuf,

        /// 输出目录
        #[arg(short, long, default_value = "output")]
        output: PathBuf,

        /// 工作线程数
        #[arg(short, long, default_value_t = 1)]
        workers: usize,

        /// 最大执行次数
        #[arg(short, long)]
        max_iterations: Option<u64>,

        /// 超时时间（秒）
        #[arg(long, default_value_t = 5)]
        timeout: u64,

        /// 覆盖率模式
        #[arg(long, default_value = "simulated", value_parser = ["qemu", "intelpt", "simulated"])]
        mode: String,

        /// 启用状态感知变异
        #[arg(long, default_value_t = true)]
        state_aware: bool,

        /// 每个会话的最大消息数
        #[arg(long, default_value_t = 10)]
        max_messages: usize,
    },

    /// 录制会话（从PCAP或手动输入）
    Record {
        /// 输入PCAP文件路径
        #[arg(short, long)]
        pcap: Option<PathBuf>,

        /// 手动输入的消息文件目录
        #[arg(short, long)]
        messages: Option<PathBuf>,

        /// 输出录制文件
        #[arg(short, long, default_value = "recorded_sessions")]
        output: PathBuf,

        /// 会话名称
        #[arg(short, long)]
        name: Option<String>,

        /// 协议类型
        #[arg(short, long)]
        protocol: Option<String>,
    },

    /// 列出已录制的会话
    List {
        /// 录制文件目录
        #[arg(short, long, default_value = "recorded_sessions")]
        dir: PathBuf,
    },

    /// 播放已录制的会话
    Play {
        /// 录制会话文件
        #[arg(short, long)]
        session: PathBuf,

        /// 目标程序路径
        #[arg(short, long)]
        target: PathBuf,

        /// 覆盖率模式
        #[arg(long, default_value = "simulated", value_parser = ["qemu", "intelpt", "simulated"])]
        mode: String,
    },
}

pub fn parse_mode(mode: &str) -> CoverageMode {
    match mode.to_lowercase().as_str() {
        "qemu" => CoverageMode::Qemu,
        "intelpt" => CoverageMode::IntelPT,
        "simulated" => CoverageMode::Simulated,
        _ => CoverageMode::Simulated,
    }
}

pub fn run_cli() -> Result<()> {
    let cli = Cli::parse();

    match cli.command {
        Commands::Run { 
            target, 
            input, 
            output, 
            workers, 
            max_iterations, 
            timeout,
            mode,
        } => {
            let coverage_mode = parse_mode(&mode);
            cmd_run(target, input, output, workers, max_iterations, timeout, coverage_mode)
        }
        Commands::Minimize { crash, output, target, mode } => {
            let coverage_mode = parse_mode(&mode);
            cmd_minimize(crash, output, target, coverage_mode)
        }
        Commands::Statemachine { session, output } => {
            cmd_statemachine(session, output)
        }
        Commands::SeedGen { pcap, samples, output } => {
            cmd_seedgen(pcap, samples, output)
        }
        Commands::Analyze { crashes, output } => {
            cmd_analyze(crashes, output)
        }
        Commands::Stats { output } => {
            cmd_stats(output)
        }
        Commands::Session { subcommand } => {
            match subcommand {
                SessionCommands::Run { target, input, output, workers, max_iterations, timeout, mode, state_aware, max_messages } => {
                    cmd_session_run(target, input, output, workers, max_iterations, timeout, mode, state_aware, max_messages)
                }
                SessionCommands::Record { pcap, messages, output, name, protocol } => {
                    cmd_session_record(pcap, messages, output, name, protocol)
                }
                SessionCommands::List { dir } => {
                    cmd_session_list(dir)
                }
                SessionCommands::Play { session, target, mode } => {
                    cmd_session_play(session, target, mode)
                }
            }
        }
    }
}

fn cmd_run(
    target: PathBuf,
    input: PathBuf,
    output: PathBuf,
    workers: usize,
    max_iterations: Option<u64>,
    timeout: u64,
    mode: CoverageMode,
) -> Result<()> {
    println!("========================================");
    println!("   二进制协议模糊测试工具");
    println!("========================================");
    println!();

    if !target.exists() {
        eprintln!("[!] 警告: 目标程序 {:?} 不存在，将使用模拟模式", target);
    }

    if !input.exists() {
        return Err(anyhow::anyhow!("输入目录 {:?} 不存在", input));
    }

    let mut fuzzer = Fuzzer::new(target, input, output.clone(), workers, mode)?;
    
    fuzzer.set_timeout(Duration::from_secs(timeout));
    
    fuzzer.initialize()?;
    println!();
    
    println!("[*] 按 Ctrl+C 停止模糊测试");
    println!();
    
    fuzzer.run_with_workers(max_iterations)?;

    println!();
    println!("[+] 模糊测试完成");
    println!("[+] 结果保存在: {:?}", output);
    
    Ok(())
}

fn cmd_minimize(
    crash_file: PathBuf,
    output_file: PathBuf,
    target: PathBuf,
    mode: CoverageMode,
) -> Result<()> {
    println!("========================================");
    println!("   崩溃输入最小化工具");
    println!("========================================");
    println!();

    if !crash_file.exists() {
        return Err(anyhow::anyhow!("崩溃文件 {:?} 不存在", crash_file));
    }

    let crash_data = std::fs::read(&crash_file)
        .with_context(|| format!("无法读取崩溃文件: {:?}", crash_file))?;

    println!("[*] 原始输入长度: {} 字节", crash_data.len());
    println!("[*] 原始输入: {}", hex::encode(&crash_data));
    println!();

    let mut engine = CoverageEngine::new(target, mode);
    let output_dir = output_file.parent()
        .map(|p| p.to_path_buf())
        .unwrap_or_else(|| PathBuf::from("."));
    let mut analyzer = CrashAnalyzer::new(output_dir);

    println!("[*] 开始最小化...");
    println!();

    let minimal = analyzer.minimize_crash(&mut engine, &crash_data)?;
    
    println!();
    println!("[+] 最小化完成");
    println!("[+] 原始长度: {} 字节", crash_data.len());
    println!("[+] 最小长度: {} 字节", minimal.len());
    println!("[+] 减少: {}%", (1.0 - minimal.len() as f64 / crash_data.len() as f64) * 100.0);
    println!("[+] 最小化输入: {}", hex::encode(&minimal));

    std::fs::write(&output_file, &minimal)
        .with_context(|| format!("无法写入输出文件: {:?}", output_file))?;

    println!();
    println!("[+] 结果已保存到: {:?}", output_file);

    Ok(())
}

fn cmd_statemachine(
    session_dir: PathBuf,
    output_file: PathBuf,
) -> Result<()> {
    println!("========================================");
    println!("   协议状态机推断工具");
    println!("========================================");
    println!();

    if !session_dir.exists() {
        return Err(anyhow::anyhow!("会话目录 {:?} 不存在", session_dir));
    }

    let output_dir = output_file.parent()
        .map(|p| p.to_path_buf())
        .unwrap_or_else(|| PathBuf::from("."));
    
    let mut inferrer = StateMachineInferrer::new(output_dir);

    println!("[*] 从 {:?} 加载会话数据...", session_dir);
    
    inferrer.load_from_logs(&session_dir)?;

    println!("[+] 加载了 {} 个状态", inferrer.states().len());
    println!("[+] 加载了 {} 个转换", inferrer.transitions().len());
    println!();

    println!("[*] 推断状态机...");
    let fsm = inferrer.infer_state_machine();
    
    println!("[+] 状态总数: {}", fsm.states.len());
    println!("[+] 转换总数: {}", fsm.transitions.len());
    println!("[+] 接受状态数: {}", fsm.accepting_states.len());
    println!();

    println!("[*] 导出DOT格式到 {:?}...", output_file);
    inferrer.export_dot(&output_file)?;

    println!();
    println!("[+] 状态机已导出");
    println!("[+] 使用以下命令生成图片:");
    println!("    dot -Tpng {:?} -o fsm.png", output_file);
    println!("    xdot {:?}", output_file);

    Ok(())
}

fn cmd_seedgen(
    pcap_file: Option<PathBuf>,
    samples: Option<PathBuf>,
    output_dir: PathBuf,
) -> Result<()> {
    println!("========================================");
    println!("   种子生成工具");
    println!("========================================");
    println!();

    if pcap_file.is_none() && samples.is_none() {
        return Err(anyhow::anyhow!("必须提供 --pcap 或 --samples 参数"));
    }

    let mut generator = SeedGenerator::new(output_dir.clone());
    let mut total_seeds = 0;

    if let Some(pcap) = pcap_file {
        if !pcap.exists() {
            return Err(anyhow::anyhow!("PCAP文件 {:?} 不存在", pcap));
        }

        println!("[*] 从PCAP文件 {:?} 提取种子...", pcap);
        let seeds = generator.generate_from_pcap(&pcap)?;
        total_seeds += seeds.len();
        println!("[+] 从PCAP提取了 {} 个种子", seeds.len());
        println!();
    }

    if let Some(sample_path) = samples {
        if !sample_path.exists() {
            return Err(anyhow::anyhow!("样本路径 {:?} 不存在", sample_path));
        }

        println!("[*] 从样本 {:?} 提取种子...", sample_path);
        let seeds = generator.generate_from_samples(&sample_path)?;
        total_seeds += seeds.len();
        println!("[+] 从样本提取了 {} 个种子", seeds.len());
        println!();
    }

    println!("========================================");
    println!("[+] 共生成 {} 个种子", total_seeds);
    println!("[+] 种子保存在: {:?}", output_dir);
    println!("========================================");

    Ok(())
}

fn cmd_analyze(
    crashes_dir: PathBuf,
    output_dir: PathBuf,
) -> Result<()> {
    println!("========================================");
    println!("   崩溃分析工具");
    println!("========================================");
    println!();

    if !crashes_dir.exists() {
        return Err(anyhow::anyhow!("崩溃目录 {:?} 不存在", crashes_dir));
    }

    std::fs::create_dir_all(&output_dir)?;

    let mut analyzer = CrashAnalyzer::new(output_dir.clone());

    println!("[*] 分析崩溃文件...");
    println!();

    let mut processed = 0;
    let mut unique = 0;

    for entry in std::fs::read_dir(&crashes_dir)? {
        let entry = entry?;
        let path = entry.path();
        
        if path.is_file() {
            let ext = path.extension().and_then(|e| e.to_str());
            if ext == Some("bin") || ext == Some("crash") {
                println!("[*] 处理: {:?}", path.file_name().unwrap_or_default());
                
                match crate::crash::create_crash_from_execution(
                    std::fs::read(&path)?,
                    Some(11),
                    Some(crate::types::Registers::new()),
                    Some(crate::types::CallStack { frames: Vec::new() }),
                    crate::types::Coverage::new(),
                    None,
                ) {
                    Some(crash) => {
                        let classified = analyzer.classify_crash(
                            crash.input_data,
                            crash.crash_type,
                            crash.registers,
                            crash.call_stack,
                            crash.coverage,
                            crash.parent_seed_id,
                        );
                        
                        if !classified.is_duplicate {
                            unique += 1;
                            analyzer.save_crash(&classified)?;
                        }
                        
                        analyzer.add_crash(classified);
                        processed += 1;
                    }
                    None => {
                        eprintln!("[!] 无法创建崩溃信息: {:?}", path);
                    }
                }
            }
        }
    }

    println!();
    println!("========================================");
    println!("[+] 分析完成");
    println!("[+] 处理崩溃数: {}", processed);
    println!("[+] 唯一崩溃数: {}", unique);
    println!("[+] 重复崩溃数: {}", processed - unique);
    println!("========================================");

    analyzer.save_summary()?;
    
    println!();
    println!("[+] 分析结果保存在: {:?}", output_dir);

    Ok(())
}

fn cmd_stats(
    output_dir: PathBuf,
) -> Result<()> {
    println!("========================================");
    println!("   模糊测试统计");
    println!("========================================");
    println!();

    let stats_file = output_dir.join("stats.json");
    if !stats_file.exists() {
        return Err(anyhow::anyhow!("统计文件 {:?} 不存在", stats_file));
    }

    let stats_content = std::fs::read_to_string(&stats_file)?;
    let stats: crate::types::FuzzerStats = serde_json::from_str(&stats_content)?;

    println!("总执行次数: {}", stats.total_executions);
    println!("执行速度: {:.2} /秒", stats.execs_per_sec);
    println!("运行时间: {:?}", stats.running_time);
    println!();
    println!("崩溃数: {}", stats.crashes);
    println!("唯一崩溃: {}", stats.unique_crashes);
    println!("超时数: {}", stats.timeouts);
    println!();
    println!("种子数: {}", stats.seeds);
    println!("边覆盖率: {}", stats.edges_found);
    println!("块覆盖率: {}", stats.blocks_found);
    println!();

    let coverage_file = output_dir.join("coverage.json");
    if coverage_file.exists() {
        let coverage_content = std::fs::read_to_string(&coverage_file)?;
        let coverage: crate::types::Coverage = serde_json::from_str(&coverage_content)?;
        
        println!("覆盖率统计:");
        println!("  总边数: {}", coverage.edges.len());
        println!("  总块数: {}", coverage.blocks.len());
        println!("  执行最多的边:");
        
        let mut edges: Vec<_> = coverage.edge_counts.iter().collect();
        edges.sort_by_key(|(_, c)| std::cmp::Reverse(**c));
        
        for (i, (edge, count)) in edges.iter().take(10).enumerate() {
            println!("    {}: {:016x} - {} 次", i + 1, edge, count);
        }
    }

    Ok(())
}

fn cmd_session_run(
    target: PathBuf,
    input: PathBuf,
    output: PathBuf,
    workers: usize,
    max_iterations: Option<u64>,
    timeout: u64,
    mode: String,
    state_aware: bool,
    max_messages: usize,
) -> Result<()> {
    println!("========================================");
    println!("   会话模式模糊测试");
    println!("========================================");
    println!();

    let coverage_mode = parse_mode(&mode);

    if !target.exists() {
        eprintln!("[!] 警告: 目标程序 {:?} 不存在，将使用模拟模式", target);
    }

    if !input.exists() {
        return Err(anyhow::anyhow!("输入目录 {:?} 不存在", input));
    }

    let mut config = SessionFuzzerConfig::default();
    config.mode = SessionMode::MessageSequence;
    config.max_messages_per_session = max_messages;
    config.state_aware_mutation = state_aware;
    config.strategy.state_aware = state_aware;

    let mut fuzzer = Fuzzer::new(target, input.clone(), output.clone(), workers, coverage_mode)?;
    
    fuzzer.set_timeout(Duration::from_secs(timeout));
    fuzzer.set_session_config(config);
    
    load_sessions_from_directory(&mut fuzzer, &input)?;
    
    fuzzer.initialize()?;
    println!();
    
    println!("[*] 按 Ctrl+C 停止模糊测试");
    println!();
    
    fuzzer.run_session_fuzzing(max_iterations)?;

    println!();
    println!("[+] 会话模糊测试完成");
    println!("[+] 结果保存在: {:?}", output);
    
    Ok(())
}

fn load_sessions_from_directory(fuzzer: &mut Fuzzer, dir: &PathBuf) -> Result<()> {
    if !dir.exists() {
        return Ok(());
    }

    let mut count = 0;
    for entry in std::fs::read_dir(dir)? {
        let entry = entry?;
        let path = entry.path();
        
        if path.is_file() && path.extension().and_then(|s| s.to_str()) == Some("json") {
            if let Ok(content) = std::fs::read_to_string(&path) {
                if let Ok(sequence) = serde_json::from_str::<MessageSequence>(&content) {
                    fuzzer.add_message_sequence(sequence);
                    count += 1;
                }
            }
        }
    }

    println!("[+] 从 {:?} 加载了 {} 个会话", dir, count);
    Ok(())
}

fn cmd_session_record(
    pcap: Option<PathBuf>,
    messages: Option<PathBuf>,
    output: PathBuf,
    name: Option<String>,
    protocol: Option<String>,
) -> Result<()> {
    println!("========================================");
    println!("   会话录制工具");
    println!("========================================");
    println!();

    if pcap.is_none() && messages.is_none() {
        return Err(anyhow::anyhow!("必须提供 --pcap 或 --messages 参数"));
    }

    std::fs::create_dir_all(&output)?;

    let mut sequences: Vec<MessageSequence> = Vec::new();

    if let Some(pcap_path) = pcap {
        if !pcap_path.exists() {
            return Err(anyhow::anyhow!("PCAP文件 {:?} 不存在", pcap_path));
        }
        println!("[*] 从PCAP文件 {:?} 提取会话...", pcap_path);
        println!("[!] PCAP解析功能需要额外开发，当前为模拟模式");
        
        let mut seq = MessageSequence::new();
        seq.name = name.clone();
        seq.protocol = protocol.clone();
        seq.add_message(Message::new(vec![0x01, 0x00, 0x00, 0x00]));
        seq.add_message(Message::new(vec![0x02, 0x00, 0x00, 0x00]));
        sequences.push(seq);
    }

    if let Some(msg_path) = messages {
        if !msg_path.exists() {
            return Err(anyhow::anyhow!("消息目录 {:?} 不存在", msg_path));
        }
        println!("[*] 从消息目录 {:?} 提取会话...", msg_path);
        
        let mut msg_files: Vec<_> = std::fs::read_dir(&msg_path)?
            .filter_map(|e| e.ok())
            .filter(|e| e.path().is_file())
            .collect();
        msg_files.sort_by_key(|e| e.file_name());

        let mut seq = MessageSequence::new();
        seq.name = name.clone();
        seq.protocol = protocol.clone();

        for entry in msg_files {
            let path = entry.path();
            if let Ok(data) = std::fs::read(&path) {
                seq.add_message(Message::new(data));
            }
        }

        if !seq.messages.is_empty() {
            sequences.push(seq);
        }
    }

    for (i, seq) in sequences.iter().enumerate() {
        let filename = format!("session_{}.json", i);
        let path = output.join(filename);
        let json = serde_json::to_string_pretty(seq)?;
        std::fs::write(&path, json)?;
        println!("[+] 保存会话 {:?} ({} 条消息)", path, seq.messages.len());
    }

    println!();
    println!("[+] 录制完成");
    println!("[+] 共录制 {} 个会话", sequences.len());
    println!("[+] 保存在: {:?}", output);

    Ok(())
}

fn cmd_session_list(dir: PathBuf) -> Result<()> {
    println!("========================================");
    println!("   已录制会话列表");
    println!("========================================");
    println!();

    if !dir.exists() {
        println!("[!] 目录 {:?} 不存在", dir);
        return Ok(());
    }

    let mut count = 0;
    for entry in std::fs::read_dir(&dir)? {
        let entry = entry?;
        let path = entry.path();
        
        if path.is_file() && path.extension().and_then(|s| s.to_str()) == Some("json") {
            if let Ok(content) = std::fs::read_to_string(&path) {
                if let Ok(sequence) = serde_json::from_str::<MessageSequence>(&content) {
                    count += 1;
                    println!("会话 {}: {}", count, sequence.id);
                    println!("  名称: {:?}", sequence.name.unwrap_or_else(|| "(无名称)".to_string()));
                    println!("  协议: {:?}", sequence.protocol.unwrap_or_else(|| "(未知)".to_string()));
                    println!("  消息数: {}", sequence.messages.len());
                    println!("  标签: {:?}", sequence.tags);
                    println!();
                }
            }
        }
    }

    if count == 0 {
        println!("[!] 未找到已录制的会话");
    } else {
        println!("[+] 共 {} 个会话", count);
    }

    Ok(())
}

fn cmd_session_play(
    session_file: PathBuf,
    target: PathBuf,
    mode: String,
) -> Result<()> {
    println!("========================================");
    println!("   会话播放工具");
    println!("========================================");
    println!();

    if !session_file.exists() {
        return Err(anyhow::anyhow!("会话文件 {:?} 不存在", session_file));
    }

    let content = std::fs::read_to_string(&session_file)?;
    let sequence: MessageSequence = serde_json::from_str(&content)?;

    println!("[*] 会话 ID: {}", sequence.id);
    println!("[*] 会话名称: {:?}", sequence.name);
    println!("[*] 消息数量: {}", sequence.messages.len());
    println!();

    let coverage_mode = parse_mode(&mode);
    let mut engine = CoverageEngine::new(target, coverage_mode);

    println!("[*] 开始播放会话...");
    println!();

    for (i, msg) in sequence.messages.iter().enumerate() {
        println!("[*] 发送消息 {} / {}", i + 1, sequence.messages.len());
        println!("    数据长度: {} 字节", msg.data.len());
        println!("    数据: {}", hex::encode(&msg.data));
        
        let result = engine.run_target(&msg.data);
        
        match result {
            Ok(exec_result) => {
                if exec_result.crashed {
                    println!("[!] 检测到崩溃!");
                    break;
                } else if exec_result.timeout {
                    println!("[!] 超时");
                } else {
                    println!("[+] 成功");
                }
                
                if let Some(ref output) = exec_result.stdout {
                    println!("    响应: {} 字节", output.len());
                }
            }
            Err(e) => {
                println!("[!] 执行错误: {}", e);
            }
        }
        println!();
    }

    println!("[+] 会话播放完成");

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_parse_mode() {
        assert!(matches!(parse_mode("qemu"), CoverageMode::Qemu));
        assert!(matches!(parse_mode("intelpt"), CoverageMode::IntelPT));
        assert!(matches!(parse_mode("simulated"), CoverageMode::Simulated));
        assert!(matches!(parse_mode("unknown"), CoverageMode::Simulated));
        assert!(matches!(parse_mode("QEMU"), CoverageMode::Qemu));
    }

    #[test]
    fn test_cli_help() {
        use clap::Parser;
        let args = vec!["fuzz", "--help"];
        assert!(Cli::try_parse_from(args).is_err());
    }

    #[test]
    fn test_cli_run_parse() {
        use clap::Parser;
        let args = vec![
            "fuzz", "run",
            "--target", "./server",
            "--input", "seeds/",
            "--workers", "4",
            "--max-iterations", "10000",
        ];
        
        let cli = Cli::try_parse_from(args).unwrap();
        match cli.command {
            Commands::Run { target, input, workers, max_iterations, .. } => {
                assert_eq!(target, PathBuf::from("./server"));
                assert_eq!(input, PathBuf::from("seeds/"));
                assert_eq!(workers, 4);
                assert_eq!(max_iterations, Some(10000));
            }
            _ => panic!("Expected Run command"),
        }
    }

    #[test]
    fn test_cli_minimize_parse() {
        use clap::Parser;
        let args = vec![
            "fuzz", "minimize",
            "--crash", "crash.bin",
            "--output", "minimal.bin",
            "--target", "./server",
        ];
        
        let cli = Cli::try_parse_from(args).unwrap();
        match cli.command {
            Commands::Minimize { crash, output, target, .. } => {
                assert_eq!(crash, PathBuf::from("crash.bin"));
                assert_eq!(output, PathBuf::from("minimal.bin"));
                assert_eq!(target, PathBuf::from("./server"));
            }
            _ => panic!("Expected Minimize command"),
        }
    }

    #[test]
    fn test_cli_statemachine_parse() {
        use clap::Parser;
        let args = vec![
            "fuzz", "statemachine",
            "--session", "logs/",
            "--output", "fsm.dot",
        ];
        
        let cli = Cli::try_parse_from(args).unwrap();
        match cli.command {
            Commands::Statemachine { session, output } => {
                assert_eq!(session, PathBuf::from("logs/"));
                assert_eq!(output, PathBuf::from("fsm.dot"));
            }
            _ => panic!("Expected Statemachine command"),
        }
    }

    #[test]
    fn test_cli_seedgen_parse() {
        use clap::Parser;
        let args = vec![
            "fuzz", "seedgen",
            "--pcap", "traffic.pcap",
            "--output", "seeds/",
        ];
        
        let cli = Cli::try_parse_from(args).unwrap();
        match cli.command {
            Commands::SeedGen { pcap, output, .. } => {
                assert_eq!(pcap, Some(PathBuf::from("traffic.pcap")));
                assert_eq!(output, PathBuf::from("seeds/"));
            }
            _ => panic!("Expected SeedGen command"),
        }
    }
}
