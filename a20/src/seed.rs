use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::SystemTime;

use anyhow::{anyhow, Context, Result};

use pnet::packet::ethernet::EthernetPacket;
use pnet::packet::ipv4::Ipv4Packet;
use pnet::packet::ipv6::Ipv6Packet;
use pnet::packet::tcp::TcpPacket;
use pnet::packet::udp::UdpPacket;
use pnet::packet::Packet;
use sha2::{Digest, Sha256};

use crate::types::{Seed, SeedMetadata, SeedSource};

pub struct SeedGenerator {
    output_dir: PathBuf,
    seeds: Vec<Seed>,
}

impl SeedGenerator {
    pub fn new(output_dir: PathBuf) -> Self {
        Self {
            output_dir,
            seeds: Vec::new(),
        }
    }

    pub fn generate_from_pcap(&mut self, pcap_file: &Path) -> Result<Vec<Seed>> {
        let packets = self.read_pcap(pcap_file)?;
        let mut extracted = Vec::new();

        for (i, packet_data) in packets.iter().enumerate() {
            if let Some(payload) = self.extract_application_payload(packet_data) {
                if !payload.is_empty() {
                    let seed = self.create_seed(
                        payload,
                        SeedSource::Pcap {
                            file: pcap_file.to_string_lossy().to_string(),
                            packet_index: i,
                        },
                    );
                    extracted.push(seed);
                }
            }
        }

        self.deduplicate_and_save(&extracted)?;
        Ok(extracted)
    }

    pub fn generate_from_samples(&mut self, sample_dir: &Path) -> Result<Vec<Seed>> {
        let mut extracted = Vec::new();

        if sample_dir.is_dir() {
            for entry in fs::read_dir(sample_dir)? {
                let entry = entry?;
                let path = entry.path();
                if path.is_file() {
                    match self.read_sample_file(&path) {
                        Ok(data) => {
                            let seed = self.create_seed(
                                data,
                                SeedSource::UserProvided {
                                    file: path.to_string_lossy().to_string(),
                                },
                            );
                            extracted.push(seed);
                        }
                        Err(e) => {
                            eprintln!("Warning: could not read {:?}: {}", path, e);
                        }
                    }
                }
            }
        } else {
            let data = self.read_sample_file(sample_dir)?;
            let seed = self.create_seed(
                data,
                SeedSource::UserProvided {
                    file: sample_dir.to_string_lossy().to_string(),
                },
            );
            extracted.push(seed);
        }

        self.deduplicate_and_save(&extracted)?;
        Ok(extracted)
    }

    pub fn add_seed(&mut self, data: Vec<u8>, source: SeedSource) -> Seed {
        let seed = self.create_seed(data, source);
        self.seeds.push(seed.clone());
        seed
    }

    pub fn seeds(&self) -> &[Seed] {
        &self.seeds
    }

    pub fn load_seeds(&mut self, input_dir: &Path) -> Result<Vec<Seed>> {
        let mut seeds = Vec::new();

        if input_dir.is_dir() {
            for entry in fs::read_dir(input_dir)? {
                let entry = entry?;
                let path = entry.path();
                if path.is_file() {
                    let ext = path.extension().and_then(|e| e.to_str());
                    if ext == Some("bin") || ext == Some("seed") {
                        match fs::read(&path) {
                            Ok(data) => {
                                let seed = self.create_seed(
                                    data,
                                    SeedSource::UserProvided {
                                        file: path.to_string_lossy().to_string(),
                                    },
                                );
                                seeds.push(seed);
                            }
                            Err(e) => {
                                eprintln!("Warning: could not read seed {:?}: {}", path, e);
                            }
                        }
                    }
                }
            }
        }

        self.seeds.extend(seeds.clone());
        Ok(seeds)
    }

    fn read_pcap(&self, pcap_file: &Path) -> Result<Vec<Vec<u8>>> {
        let file = fs::File::open(pcap_file)
            .with_context(|| format!("Could not open PCAP file: {:?}", pcap_file))?;
        let mut reader = std::io::BufReader::new(file);
        
        let mut packets = Vec::new();
        let mut header = [0u8; 24];
        
        let bytes_read = std::io::Read::read(&mut reader, &mut header)?;
        if bytes_read < 24 {
            return Err(anyhow!("Invalid PCAP file: too short"));
        }

        let magic_number = u32::from_le_bytes([header[0], header[1], header[2], header[3]]);
        let _is_native = magic_number == 0xa1b2c3d4 || magic_number == 0xd4c3b2a1;

        loop {
            let mut pkt_header = [0u8; 16];
            match std::io::Read::read(&mut reader, &mut pkt_header) {
                Ok(0) => break,
                Ok(n) if n < 16 => break,
                Ok(_) => {}
                Err(_) => break,
            }

            let incl_len = u32::from_le_bytes([
                pkt_header[8], pkt_header[9], pkt_header[10], pkt_header[11],
            ]) as usize;

            let mut pkt_data = vec![0u8; incl_len];
            match std::io::Read::read_exact(&mut reader, &mut pkt_data) {
                Ok(_) => packets.push(pkt_data),
                Err(_) => break,
            }
        }

        Ok(packets)
    }

    fn extract_application_payload(&self, packet: &[u8]) -> Option<Vec<u8>> {
        if let Some(eth) = EthernetPacket::new(packet) {
            match eth.get_ethertype().0 {
                0x0800 => {
                    if let Some(ipv4) = Ipv4Packet::new(eth.payload()) {
                        return self.extract_transport_payload(ipv4.payload(), ipv4.get_next_level_protocol().0);
                    }
                }
                0x86DD => {
                    if let Some(ipv6) = Ipv6Packet::new(eth.payload()) {
                        return self.extract_transport_payload(ipv6.payload(), ipv6.get_next_header().0);
                    }
                }
                _ => return Some(eth.payload().to_vec()),
            }
        }
        None
    }

    fn extract_transport_payload(&self, payload: &[u8], protocol: u8) -> Option<Vec<u8>> {
        match protocol {
            6 => {
                if let Some(tcp) = TcpPacket::new(payload) {
                    let data = tcp.payload().to_vec();
                    if !data.is_empty() {
                        return Some(data);
                    }
                }
            }
            17 => {
                if let Some(udp) = UdpPacket::new(payload) {
                    let data = udp.payload().to_vec();
                    if !data.is_empty() {
                        return Some(data);
                    }
                }
            }
            _ => {
                if !payload.is_empty() {
                    return Some(payload.to_vec());
                }
            }
        }
        None
    }

    fn read_sample_file(&self, path: &Path) -> Result<Vec<u8>> {
        fs::read(path).with_context(|| format!("Could not read sample file: {:?}", path))
    }

    fn create_seed(&self, data: Vec<u8>, source: SeedSource) -> Seed {
        let mut hasher = Sha256::new();
        hasher.update(&data);
        hasher.update(SystemTime::now().duration_since(SystemTime::UNIX_EPOCH).unwrap().as_nanos().to_le_bytes());
        let hash = hasher.finalize();
        
        let id = hex::encode(&hash[..16]);
        
        let metadata = SeedMetadata {
            source,
            protocol: self.detect_protocol(&data),
            message_type: self.detect_message_type(&data),
            timestamp: chrono::Utc::now(),
            tags: HashSet::new(),
        };

        Seed {
            id,
            data,
            metadata,
            fitness: 0.0,
        }
    }

    fn detect_protocol(&self, data: &[u8]) -> Option<String> {
        if data.len() < 4 {
            return None;
        }

        match &data[..4] {
            b"\x50\x52\x49\x20" => Some("HTTP".to_string()),
            b"\x47\x45\x54\x20" => Some("HTTP".to_string()),
            b"\x50\x4f\x53\x54" => Some("HTTP".to_string()),
            b"\x16\x03\x01\x00" => Some("TLS".to_string()),
            b"\x16\x03\x03\x00" => Some("TLS".to_string()),
            b"\x80\x00\x00\x00" => Some("Modbus".to_string()),
            b"\x01\x01\x00\x00" => Some("DNP3".to_string()),
            _ => {
                if data.len() >= 2 && data[0] == 0x03 && data[1] == 0x00 {
                    Some("COTP".to_string())
                } else {
                    None
                }
            }
        }
    }

    fn detect_message_type(&self, data: &[u8]) -> Option<String> {
        if data.is_empty() {
            return None;
        }

        match data[0] {
            0x01 => Some("REQUEST".to_string()),
            0x02 => Some("RESPONSE".to_string()),
            0x03 => Some("ACK".to_string()),
            0x04 => Some("DATA".to_string()),
            0x05 => Some("FIN".to_string()),
            0x06 => Some("RST".to_string()),
            _ => None,
        }
    }

    fn deduplicate_and_save(&mut self, seeds: &[Seed]) -> Result<()> {
        let mut seen = HashSet::new();
        let mut unique = Vec::new();

        for seed in seeds {
            let data_hash = self.hash_data(&seed.data);
            if !seen.contains(&data_hash) {
                seen.insert(data_hash);
                unique.push(seed.clone());
            }
        }

        fs::create_dir_all(&self.output_dir)?;

        for seed in &unique {
            let file_path = self.output_dir.join(format!("{}.bin", seed.id));
            fs::write(&file_path, &seed.data)?;
        }

        self.seeds.extend(unique);
        Ok(())
    }

    fn hash_data(&self, data: &[u8]) -> Vec<u8> {
        let mut hasher = Sha256::new();
        hasher.update(data);
        hasher.finalize().to_vec()
    }

    pub fn generate_generated_seed(&mut self, data: Vec<u8>, parent_id: Option<String>) -> Seed {
        self.create_seed(data, SeedSource::Generated { parent_id })
    }

    pub fn save_seed(&self, seed: &Seed) -> Result<()> {
        fs::create_dir_all(&self.output_dir)?;
        let file_path = self.output_dir.join(format!("{}.bin", seed.id));
        fs::write(&file_path, &seed.data)?;
        Ok(())
    }
}

pub fn generate_id(data: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(data);
    hasher.update(SystemTime::now().duration_since(SystemTime::UNIX_EPOCH).unwrap().as_nanos().to_le_bytes());
    let hash = hasher.finalize();
    hex::encode(&hash[..16])
}

pub fn is_valid_seed(data: &[u8]) -> bool {
    !data.is_empty() && data.len() <= 65536
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[test]
    fn test_generate_id() {
        let data = vec![0x01, 0x02, 0x03];
        let id1 = generate_id(&data);
        let id2 = generate_id(&data);
        assert_ne!(id1, id2);
        assert_eq!(id1.len(), 32);
    }

    #[test]
    fn test_is_valid_seed() {
        assert!(is_valid_seed(&[0x00]));
        assert!(!is_valid_seed(&[]));
        
        let large_data = vec![0x00; 65537];
        assert!(!is_valid_seed(&large_data));
    }

    #[test]
    fn test_create_seed() {
        let tmp_dir = TempDir::new().unwrap();
        let generator = SeedGenerator::new(tmp_dir.path().to_path_buf());
        
        let data = vec![0x01, 0x02, 0x03, 0x04];
        let seed = generator.create_seed(data.clone(), SeedSource::Generated { parent_id: None });
        
        assert_eq!(seed.data, data);
        assert_eq!(seed.id.len(), 32);
        assert!(seed.metadata.protocol.is_none());
    }

    #[test]
    fn test_seed_generator_from_samples() {
        let tmp_dir = TempDir::new().unwrap();
        let sample_dir = tmp_dir.path().join("samples");
        fs::create_dir_all(&sample_dir).unwrap();
        
        let sample_data = vec![0x50, 0x52, 0x49, 0x20, 0x01, 0x02];
        fs::write(sample_dir.join("test1.bin"), &sample_data).unwrap();
        
        let mut generator = SeedGenerator::new(tmp_dir.path().join("output").to_path_buf());
        let seeds = generator.generate_from_samples(&sample_dir).unwrap();
        
        assert_eq!(seeds.len(), 1);
        assert_eq!(seeds[0].data, sample_data);
        assert_eq!(seeds[0].metadata.protocol, Some("HTTP".to_string()));
    }

    #[test]
    fn test_detect_protocol_http() {
        let tmp_dir = TempDir::new().unwrap();
        let generator = SeedGenerator::new(tmp_dir.path().to_path_buf());
        
        let data = b"GET / HTTP/1.1\r\n".to_vec();
        assert_eq!(generator.detect_protocol(&data), Some("HTTP".to_string()));
        
        let data = b"POST /api HTTP/1.1\r\n".to_vec();
        assert_eq!(generator.detect_protocol(&data), Some("HTTP".to_string()));
        
        let data = b"PRI * HTTP/2.0\r\n".to_vec();
        assert_eq!(generator.detect_protocol(&data), Some("HTTP".to_string()));
    }

    #[test]
    fn test_detect_protocol_tls() {
        let tmp_dir = TempDir::new().unwrap();
        let generator = SeedGenerator::new(tmp_dir.path().to_path_buf());
        
        let data = vec![0x16, 0x03, 0x01, 0x00, 0x01, 0x02];
        assert_eq!(generator.detect_protocol(&data), Some("TLS".to_string()));
        
        let data = vec![0x16, 0x03, 0x03, 0x00, 0x01, 0x02];
        assert_eq!(generator.detect_protocol(&data), Some("TLS".to_string()));
    }

    #[test]
    fn test_load_seeds() {
        let tmp_dir = TempDir::new().unwrap();
        let seed_dir = tmp_dir.path().join("seeds");
        fs::create_dir_all(&seed_dir).unwrap();
        
        let data1 = vec![0x01, 0x02, 0x03];
        let data2 = vec![0x04, 0x05, 0x06];
        
        fs::write(seed_dir.join("seed1.bin"), &data1).unwrap();
        fs::write(seed_dir.join("seed2.seed"), &data2).unwrap();
        fs::write(seed_dir.join("not_seed.txt"), b"invalid").unwrap();
        
        let mut generator = SeedGenerator::new(tmp_dir.path().join("output").to_path_buf());
        let seeds = generator.load_seeds(&seed_dir).unwrap();
        
        assert_eq!(seeds.len(), 2);
    }

    #[test]
    fn test_add_seed() {
        let tmp_dir = TempDir::new().unwrap();
        let mut generator = SeedGenerator::new(tmp_dir.path().to_path_buf());
        
        let data = vec![0x01, 0x02, 0x03];
        let seed = generator.add_seed(data.clone(), SeedSource::Generated { parent_id: None });
        
        assert_eq!(seed.data, data);
        assert_eq!(generator.seeds().len(), 1);
    }
}
