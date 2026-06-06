const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

function generateKeyAndIv() {
  const key = crypto.randomBytes(32);
  const iv = crypto.randomBytes(16);
  return {
    key: key.toString('hex'),
    iv: iv.toString('hex'),
  };
}

function encryptFile(inputPath, outputPath, keyHex, ivHex) {
  const key = Buffer.from(keyHex, 'hex');
  const iv = Buffer.from(ivHex, 'hex');

  const cipher = crypto.createCipheriv('aes-256-cbc', key, iv);
  const input = fs.createReadStream(inputPath);
  const output = fs.createWriteStream(outputPath);

  input.pipe(cipher).pipe(output);

  return new Promise((resolve, reject) => {
    output.on('finish', resolve);
    output.on('error', reject);
  });
}

async function main() {
  const args = process.argv.slice(2);
  
  if (args.length < 1) {
    console.log('用法: node encrypt-video.js <输入文件路径> [输出文件路径]');
    console.log('示例: node encrypt-video.js video.mp4 video.enc');
    process.exit(1);
  }

  const inputPath = args[0];
  const outputPath = args[1] || path.join(
    path.dirname(inputPath),
    path.basename(inputPath, path.extname(inputPath)) + '.enc'
  );

  if (!fs.existsSync(inputPath)) {
    console.error('输入文件不存在:', inputPath);
    process.exit(1);
  }

  const { key, iv } = generateKeyAndIv();
  
  console.log('生成的密钥信息:');
  console.log('Key:', key);
  console.log('IV:', iv);
  console.log('');

  console.log('正在加密文件...');
  await encryptFile(inputPath, outputPath, key, iv);
  
  console.log('加密完成!');
  console.log('输出文件:', outputPath);
  console.log('');
  console.log('请将以下信息添加到授权服务器:');
  console.log(JSON.stringify({
    title: path.basename(inputPath),
    videoId: 'video_' + Date.now(),
    encryptionKey: key,
    encryptionIv: iv,
  }, null, 2));
}

main().catch(console.error);
