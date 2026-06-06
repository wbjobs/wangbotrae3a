use std::process;

use fuzztool::run_cli;

fn main() {
    if let Err(err) = run_cli() {
        eprintln!();
        eprintln!("========================================");
        eprintln!("   错误");
        eprintln!("========================================");
        eprintln!("错误: {:?}", err);
        eprintln!();
        
        let mut cause = err.source();
        let mut depth = 1;
        while let Some(c) = cause {
            eprintln!("  原因 {}: {:?}", depth, c);
            cause = c.source();
            depth += 1;
        }
        
        eprintln!();
        eprintln!("使用 --help 查看帮助信息");
        eprintln!();
        process::exit(1);
    }
}
