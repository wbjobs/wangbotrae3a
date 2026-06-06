use rand::prelude::*;
use rand_pcg::Pcg64;
use std::collections::HashMap;

use crate::tlv::TlvParser;
use crate::types::{LengthValidationResult, MutationType, Seed, TlvMutationAction, TlvStructure};

pub struct Mutator {
    rng: Pcg64,
    mutation_weights: HashMap<MutationType, u32>,
    max_mutations: usize,
    tlv_parser: TlvParser,
    tlv_mutation_enabled: bool,
}

impl Mutator {
    pub fn new(seed: u64) -> Self {
        let mut weights = HashMap::new();
        weights.insert(MutationType::BitFlip, 10);
        weights.insert(MutationType::ByteFlip, 8);
        weights.insert(MutationType::ByteSwap, 5);
        weights.insert(MutationType::ArithmeticAdd, 6);
        weights.insert(MutationType::ArithmeticSub, 6);
        weights.insert(MutationType::BoundaryValue, 4);
        weights.insert(MutationType::CrcCorrupt, 3);
        weights.insert(MutationType::BlockDelete, 4);
        weights.insert(MutationType::BlockDuplicate, 4);
        weights.insert(MutationType::BlockInsert, 3);
        weights.insert(MutationType::TlvAware, 8);
        weights.insert(MutationType::TlvLengthMismatch, 2);

        Self {
            rng: Pcg64::seed_from_u64(seed),
            mutation_weights: weights,
            max_mutations: 10,
            tlv_parser: TlvParser::new(seed),
            tlv_mutation_enabled: true,
        }
    }

    pub fn mutate(&mut self, data: &[u8]) -> (Vec<u8>, MutationType) {
        let mutation_type = self.select_mutation_type();
        let result = self.apply_mutation(data, &mutation_type);
        (result, mutation_type)
    }

    pub fn mutate_seed(&mut self, seed: &Seed) -> (Vec<u8>, MutationType) {
        self.mutate(&seed.data)
    }

    pub fn mutate_multiple(&mut self, data: &[u8]) -> (Vec<u8>, Vec<MutationType>) {
        let num_mutations = self.rng.gen_range(1..=self.max_mutations);
        let mut current = data.to_vec();
        let mut applied = Vec::new();

        for _ in 0..num_mutations {
            let (new_data, mut_type) = self.mutate(&current);
            current = new_data;
            applied.push(mut_type);
        }

        (current, applied)
    }

    pub fn splice(&mut self, data1: &[u8], data2: &[u8]) -> (Vec<u8>, MutationType) {
        let mut result = data1.to_vec();
        if data1.is_empty() || data2.is_empty() {
            return (result, MutationType::Splice { other_seed_id: String::new() });
        }

        let split_idx = self.rng.gen_range(0..data1.len());
        let insert_idx = self.rng.gen_range(0..data2.len());
        
        result.splice(split_idx.., data2[insert_idx..].iter().cloned());
        
        (result, MutationType::Splice { other_seed_id: String::new() })
    }

    fn select_mutation_type(&mut self) -> MutationType {
        let total: u32 = self.mutation_weights.values().sum();
        let mut r = self.rng.gen_range(0..total);

        for (mtype, weight) in &self.mutation_weights {
            if r < *weight {
                return mtype.clone();
            }
            r -= *weight;
        }

        MutationType::BitFlip
    }

    fn apply_mutation(&mut self, data: &[u8], mutation_type: &MutationType) -> Vec<u8> {
        if data.is_empty() {
            return vec![self.rng.gen()];
        }

        match mutation_type {
            MutationType::BitFlip => self.bit_flip(data),
            MutationType::ByteFlip => self.byte_flip(data),
            MutationType::ByteSwap => self.byte_swap(data),
            MutationType::ArithmeticAdd => self.arithmetic_add(data),
            MutationType::ArithmeticSub => self.arithmetic_sub(data),
            MutationType::BoundaryValue => self.boundary_value(data),
            MutationType::CrcCorrupt => self.crc_corrupt(data),
            MutationType::BlockDelete => self.block_delete(data),
            MutationType::BlockDuplicate => self.block_duplicate(data),
            MutationType::BlockInsert => self.block_insert(data),
            MutationType::Splice { .. } => data.to_vec(),
            MutationType::TlvAware => self.tlv_aware_mutation(data),
            MutationType::TlvLengthMismatch => self.tlv_length_mismatch_mutation(data),
        }
    }

    fn bit_flip(&mut self, data: &[u8]) -> Vec<u8> {
        let mut result = data.to_vec();
        let num_flips = self.rng.gen_range(1..=8);
        
        for _ in 0..num_flips {
            let byte_idx = self.rng.gen_range(0..result.len());
            let bit_idx = self.rng.gen_range(0..8);
            result[byte_idx] ^= 1 << bit_idx;
        }
        
        result
    }

    fn byte_flip(&mut self, data: &[u8]) -> Vec<u8> {
        let mut result = data.to_vec();
        let idx = self.rng.gen_range(0..result.len());
        result[idx] = !result[idx];
        result
    }

    fn byte_swap(&mut self, data: &[u8]) -> Vec<u8> {
        let mut result = data.to_vec();
        if result.len() < 2 {
            return result;
        }

        let idx = self.rng.gen_range(0..result.len() - 1);
        result.swap(idx, idx + 1);
        result
    }

    fn arithmetic_add(&mut self, data: &[u8]) -> Vec<u8> {
        let mut result = data.to_vec();
        if result.len() < 2 {
            return self.bit_flip(data);
        }

        let sizes = [2, 4, 8];
        let size = sizes[self.rng.gen_range(0..sizes.len())];
        
        if result.len() < size {
            return self.bit_flip(data);
        }

        let idx = self.rng.gen_range(0..=result.len() - size);
        let delta: i64 = self.rng.gen_range(-128..=128);

        match size {
            2 => {
                let mut val = u16::from_le_bytes([result[idx], result[idx + 1]]) as i64;
                val = val.saturating_add(delta);
                let bytes = (val as u16).to_le_bytes();
                result[idx] = bytes[0];
                result[idx + 1] = bytes[1];
            }
            4 => {
                let mut val = u32::from_le_bytes([
                    result[idx], result[idx + 1], result[idx + 2], result[idx + 3]
                ]) as i64;
                val = val.saturating_add(delta);
                let bytes = (val as u32).to_le_bytes();
                result[idx..idx + 4].copy_from_slice(&bytes);
            }
            8 => {
                let mut bytes = [0u8; 8];
                bytes.copy_from_slice(&result[idx..idx + 8]);
                let mut val = u64::from_le_bytes(bytes) as i128;
                val = val.saturating_add(delta as i128);
                let new_bytes = (val as u64).to_le_bytes();
                result[idx..idx + 8].copy_from_slice(&new_bytes);
            }
            _ => {}
        }

        result
    }

    fn arithmetic_sub(&mut self, data: &[u8]) -> Vec<u8> {
        let mut result = data.to_vec();
        if result.len() < 2 {
            return self.bit_flip(data);
        }

        let sizes = [2, 4, 8];
        let size = sizes[self.rng.gen_range(0..sizes.len())];
        
        if result.len() < size {
            return self.bit_flip(data);
        }

        let idx = self.rng.gen_range(0..=result.len() - size);
        let delta: i64 = self.rng.gen_range(-128..=128);

        match size {
            2 => {
                let mut val = u16::from_le_bytes([result[idx], result[idx + 1]]) as i64;
                val = val.saturating_sub(delta);
                let bytes = (val as u16).to_le_bytes();
                result[idx] = bytes[0];
                result[idx + 1] = bytes[1];
            }
            4 => {
                let mut val = u32::from_le_bytes([
                    result[idx], result[idx + 1], result[idx + 2], result[idx + 3]
                ]) as i64;
                val = val.saturating_sub(delta);
                let bytes = (val as u32).to_le_bytes();
                result[idx..idx + 4].copy_from_slice(&bytes);
            }
            8 => {
                let mut bytes = [0u8; 8];
                bytes.copy_from_slice(&result[idx..idx + 8]);
                let mut val = u64::from_le_bytes(bytes) as i128;
                val = val.saturating_sub(delta as i128);
                let new_bytes = (val as u64).to_le_bytes();
                result[idx..idx + 8].copy_from_slice(&new_bytes);
            }
            _ => {}
        }

        result
    }

    fn boundary_value(&mut self, data: &[u8]) -> Vec<u8> {
        let mut result = data.to_vec();
        let boundary_values: [u8; 10] = [0x00, 0x01, 0x7F, 0x80, 0xFE, 0xFF, 0x10, 0x0F, 0xF0, 0x00];
        
        if result.len() < 2 {
            let idx = self.rng.gen_range(0..result.len());
            result[idx] = boundary_values[self.rng.gen_range(0..boundary_values.len())];
            return result;
        }

        let sizes = [1, 2, 4, 8];
        let size = sizes[self.rng.gen_range(0..sizes.len())];
        
        if result.len() < size {
            let idx = self.rng.gen_range(0..result.len());
            result[idx] = boundary_values[self.rng.gen_range(0..boundary_values.len())];
            return result;
        }

        let idx = self.rng.gen_range(0..=result.len() - size);
        let boundary_type = self.rng.gen_range(0..6);

        match boundary_type {
            0 => {
                for i in 0..size {
                    result[idx + i] = 0x00;
                }
            }
            1 => {
                for i in 0..size {
                    result[idx + i] = 0xFF;
                }
            }
            2 => {
                if size >= 1 {
                    result[idx] = 0x7F;
                    for i in 1..size {
                        result[idx + i] = 0xFF;
                    }
                }
            }
            3 => {
                if size >= 1 {
                    result[idx] = 0x80;
                    for i in 1..size {
                        result[idx + i] = 0x00;
                    }
                }
            }
            4 => {
                let pattern: Vec<u8> = match size {
                    2 => vec![0x00, 0x01],
                    4 => vec![0x00, 0x00, 0x00, 0x01],
                    8 => vec![0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x01],
                    _ => vec![0x01; 8],
                };
                for i in 0..size {
                    result[idx + i] = pattern[i];
                }
            }
            _ => {
                let pattern: Vec<u8> = match size {
                    2 => vec![0xFF, 0xFE],
                    4 => vec![0xFF, 0xFF, 0xFF, 0xFE],
                    8 => vec![0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFE],
                    _ => vec![0xFE; 8],
                };
                for i in 0..size {
                    result[idx + i] = pattern[i];
                }
            }
        }

        result
    }

    fn crc_corrupt(&mut self, data: &[u8]) -> Vec<u8> {
        let mut result = data.to_vec();
        if result.len() < 4 {
            return self.bit_flip(data);
        }

        let idx = self.rng.gen_range(0..=result.len() - 4);
        
        if self.rng.gen_bool(0.5) {
            let offset = self.rng.gen_range(1..=3);
            result[idx] = result[idx].wrapping_add(offset as u8);
        } else {
            result[idx..idx + 4].copy_from_slice(&[0xDE, 0xAD, 0xBE, 0xEF]);
        }

        result
    }

    fn block_delete(&mut self, data: &[u8]) -> Vec<u8> {
        if data.len() <= 1 {
            return data.to_vec();
        }

        let block_size = self.rng.gen_range(1..=data.len());
        let start = self.rng.gen_range(0..=data.len() - block_size);
        
        let mut result = Vec::with_capacity(data.len() - block_size);
        result.extend_from_slice(&data[..start]);
        result.extend_from_slice(&data[start + block_size..]);
        
        if result.is_empty() {
            result.push(0);
        }
        
        result
    }

    fn block_duplicate(&mut self, data: &[u8]) -> Vec<u8> {
        if data.is_empty() {
            return vec![self.rng.gen()];
        }

        let block_size = self.rng.gen_range(1..=data.len());
        let start = self.rng.gen_range(0..=data.len() - block_size);
        let insert_at = self.rng.gen_range(0..=data.len());

        let mut result = Vec::with_capacity(data.len() + block_size);
        result.extend_from_slice(&data[..insert_at]);
        result.extend_from_slice(&data[start..start + block_size]);
        result.extend_from_slice(&data[insert_at..]);
        
        result
    }

    fn block_insert(&mut self, data: &[u8]) -> Vec<u8> {
        let insert_size = self.rng.gen_range(1..=128);
        let insert_at = self.rng.gen_range(0..=data.len());

        let mut new_block = vec![0u8; insert_size];
        self.rng.fill_bytes(&mut new_block);

        let mut result = Vec::with_capacity(data.len() + insert_size);
        result.extend_from_slice(&data[..insert_at]);
        result.extend_from_slice(&new_block);
        result.extend_from_slice(&data[insert_at..]);
        
        result
    }

    pub fn set_mutation_weight(&mut self, mtype: MutationType, weight: u32) {
        self.mutation_weights.insert(mtype, weight);
    }

    pub fn set_max_mutations(&mut self, max: usize) {
        self.max_mutations = max;
    }

    pub fn set_tlv_mutation_enabled(&mut self, enabled: bool) {
        self.tlv_mutation_enabled = enabled;
    }

    pub fn is_tlv_mutation_enabled(&self) -> bool {
        self.tlv_mutation_enabled
    }

    pub fn tlv_parser(&self) -> &TlvParser {
        &self.tlv_parser
    }

    pub fn tlv_parser_mut(&mut self) -> &mut TlvParser {
        &mut self.tlv_parser
    }

    fn tlv_aware_mutation(&mut self, data: &[u8]) -> Vec<u8> {
        if self.tlv_mutation_enabled {
            if let Some((result, _, _, _)) = self.tlv_parser.mutate_tlv_aware(data) {
                return result;
            }
        }
        self.bit_flip(data)
    }

    fn tlv_length_mismatch_mutation(&mut self, data: &[u8]) -> Vec<u8> {
        if let Some(result) = self.tlv_parser.mutate_with_length_mismatch(data) {
            result
        } else {
            self.bit_flip(data)
        }
    }

    pub fn mutate_tlv_aware(&mut self, data: &[u8]) -> Option<(Vec<u8>, TlvStructure, TlvMutationAction, Vec<usize>)> {
        self.tlv_parser.mutate_tlv_aware(data)
    }

    pub fn validate_and_fix_lengths(&mut self, data: &[u8]) -> Option<Vec<u8>> {
        let mut structure = self.tlv_parser.parse(data)?;
        let _ = self.tlv_parser.fix_lengths(&mut structure);
        Some(self.tlv_parser.serialize(&structure))
    }

    pub fn validate_lengths(&mut self, data: &[u8]) -> Option<Vec<LengthValidationResult>> {
        let structure = self.tlv_parser.parse(data)?;
        Some(self.tlv_parser.validate_lengths(&structure))
    }

    pub fn dump_tlv_mutation_log(&self) -> String {
        self.tlv_parser.dump_log()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_bit_flip() {
        let mut mutator = Mutator::new(42);
        let data = vec![0x00, 0xFF, 0xAA];
        let (result, mtype) = mutator.mutate(&data);
        assert_eq!(mtype, MutationType::BitFlip);
        assert_eq!(result.len(), data.len());
    }

    #[test]
    fn test_byte_swap() {
        let mut mutator = Mutator::new(42);
        let data = vec![0x01, 0x02, 0x03];
        let result = mutator.byte_swap(&data);
        assert_eq!(result.len(), data.len());
    }

    #[test]
    fn test_boundary_value() {
        let mut mutator = Mutator::new(42);
        let data = vec![0x12, 0x34, 0x56, 0x78];
        let result = mutator.boundary_value(&data);
        assert_eq!(result.len(), data.len());
    }

    #[test]
    fn test_block_operations() {
        let mut mutator = Mutator::new(42);
        let data = vec![0x01, 0x02, 0x03, 0x04, 0x05];
        
        let deleted = mutator.block_delete(&data);
        assert!(deleted.len() < data.len() || deleted.len() == 1);
        
        let duplicated = mutator.block_duplicate(&data);
        assert!(duplicated.len() > data.len());
        
        let inserted = mutator.block_insert(&data);
        assert!(inserted.len() > data.len());
    }

    #[test]
    fn test_splice() {
        let mut mutator = Mutator::new(42);
        let data1 = vec![0x01, 0x02, 0x03];
        let data2 = vec![0x04, 0x05, 0x06];
        let (result, _) = mutator.splice(&data1, &data2);
        assert!(!result.is_empty());
    }

    #[test]
    fn test_tlv_aware_mutation() {
        let mut mutator = Mutator::new(42);
        let data = vec![0x01, 0x03, 0x11, 0x22, 0x33];

        let (result, structure, _action, _path) = mutator.mutate_tlv_aware(&data).unwrap();

        assert!(!result.is_empty());
        assert_eq!(structure.fields.len(), 1);

        let validation = mutator.validate_lengths(&result).unwrap();
        assert!(validation.iter().all(|v| v.is_valid));
    }

    #[test]
    fn test_tlv_length_auto_fix() {
        let mut mutator = Mutator::new(42);
        let data = vec![0x01, 0x05, 0x11, 0x22, 0x33];

        let validation = mutator.validate_lengths(&data).unwrap();
        assert!(!validation[0].is_valid);
        assert_eq!(validation[0].expected_length, 5);
        assert_eq!(validation[0].actual_length, 3);

        let fixed = mutator.validate_and_fix_lengths(&data).unwrap();
        let revalidation = mutator.validate_lengths(&fixed).unwrap();
        assert!(revalidation.iter().all(|v| v.is_valid));
    }

    #[test]
    fn test_nested_tlv_mutation() {
        let mut mutator = Mutator::new(42);
        let data = vec![
            0x20, 0x08,
            0x01, 0x02, 0x11, 0x22,
            0x02, 0x02, 0x33, 0x44,
        ];

        let (result, structure, _action, path) = mutator.mutate_tlv_aware(&data).unwrap();

        assert!(!result.is_empty());
        assert_eq!(structure.fields.len(), 1);
        assert!(structure.fields[0].children.len() >= 1);
        assert_eq!(path, vec![0]);

        let validation = mutator.validate_lengths(&result).unwrap();
        assert!(validation.iter().all(|v| v.is_valid));
    }

    #[test]
    fn test_tlv_mutation_log() {
        let mut mutator = Mutator::new(42);
        let data = vec![0x01, 0x03, 0x11, 0x22, 0x33];

        let _ = mutator.mutate_tlv_aware(&data);
        let _ = mutator.mutate_tlv_aware(&data);

        let log = mutator.dump_tlv_mutation_log();
        assert!(log.contains("TLV Mutation Log"));
        assert!(log.contains("Entry 0"));
        assert!(log.contains("Entry 1"));
    }

    #[test]
    fn test_tlv_mutation_enabled_flag() {
        let mut mutator = Mutator::new(42);
        assert!(mutator.is_tlv_mutation_enabled());

        mutator.set_tlv_mutation_enabled(false);
        assert!(!mutator.is_tlv_mutation_enabled());

        let data = vec![0x01, 0x03, 0x11, 0x22, 0x33];
        let result = mutator.tlv_aware_mutation(&data);
        assert_eq!(result.len(), data.len());
    }

    #[test]
    fn test_extend_value_updates_length() {
        let mut mutator = Mutator::new(123);
        let data = vec![0x01, 0x03, 0x11, 0x22, 0x33];

        let (result, structure, action, _path) = mutator.mutate_tlv_aware(&data).unwrap();

        if let TlvMutationAction::ModifyValue { old_len, new_len } = action {
            if new_len > old_len {
                assert!(result.len() > data.len());
                assert_eq!(structure.fields[0].length, new_len as u64);
            }
        }

        let validation = mutator.validate_lengths(&result).unwrap();
        assert!(validation.iter().all(|v| v.is_valid));
    }

    #[test]
    fn test_truncate_value_updates_length() {
        let mut mutator = Mutator::new(999);
        let data = vec![0x01, 0x05, 0x11, 0x22, 0x33, 0x44, 0x55];

        let (result, structure, action, _path) = mutator.mutate_tlv_aware(&data).unwrap();

        if let TlvMutationAction::ModifyValue { old_len, new_len } = action {
            if new_len < old_len {
                assert!(result.len() < data.len());
                assert_eq!(structure.fields[0].length, new_len as u64);
            }
        }

        let validation = mutator.validate_lengths(&result).unwrap();
        assert!(validation.iter().all(|v| v.is_valid));
    }

    #[test]
    fn test_multiple_tlv_fields() {
        let mut mutator = Mutator::new(456);
        let data = vec![
            0x01, 0x02, 0x11, 0x22,
            0x02, 0x03, 0xAA, 0xBB, 0xCC,
            0x03, 0x01, 0xFF,
        ];

        let (result, structure, _action, path) = mutator.mutate_tlv_aware(&data).unwrap();

        assert_eq!(structure.fields.len(), 3);
        assert!(path.len() >= 1);
        assert!(path[0] < 3);

        let validation = mutator.validate_lengths(&result).unwrap();
        assert!(validation.iter().all(|v| v.is_valid));
    }

    #[test]
    fn test_length_mismatch_mutation() {
        let mut mutator = Mutator::new(789);
        let data = vec![0x01, 0x03, 0x11, 0x22, 0x33];

        let result = mutator.tlv_length_mismatch_mutation(&data);

        let validation = mutator.validate_lengths(&result).unwrap();
        assert!(validation.iter().any(|v| !v.is_valid));
    }
}
