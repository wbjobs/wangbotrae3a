use rand::prelude::*;
use rand_pcg::Pcg64;

use crate::types::{
    LengthFieldEndian, LengthValidationResult, TlvField, TlvFormat, TlvMutationAction,
    TlvMutationLog, TlvMutationLogEntry, TlvStructure,
};

pub struct TlvParser {
    rng: Pcg64,
    pub mutation_log: TlvMutationLog,
    endian: LengthFieldEndian,
    enabled_formats: Vec<TlvFormat>,
}

impl TlvParser {
    pub fn new(seed: u64) -> Self {
        Self {
            rng: Pcg64::seed_from_u64(seed),
            mutation_log: TlvMutationLog::new(1000),
            endian: LengthFieldEndian::BigEndian,
            enabled_formats: vec![
                TlvFormat::Standard,
                TlvFormat::BerTlv,
                TlvFormat::EmvTlv,
            ],
        }
    }

    pub fn set_endian(&mut self, endian: LengthFieldEndian) {
        self.endian = endian;
    }

    pub fn parse(&mut self, data: &[u8]) -> Option<TlvStructure> {
        let formats: Vec<TlvFormat> = self.enabled_formats.clone();
        for format in &formats {
            if let Some(structure) = self.try_parse_format(data, format.clone()) {
                return Some(structure);
            }
        }
        None
    }

    pub fn try_parse_format(&mut self, data: &[u8], format: TlvFormat) -> Option<TlvStructure> {
        let mut offset = 0;
        let mut fields = Vec::new();

        while offset < data.len() {
            match self.parse_field(data, offset, &format, 0) {
                Ok((field, new_offset)) => {
                    offset = new_offset;
                    fields.push(field);
                }
                Err(_) => {
                    if fields.is_empty() {
                        return None;
                    }
                    break;
                }
            }
        }

        if fields.is_empty() {
            None
        } else {
            Some(TlvStructure {
                fields,
                raw_data: data.to_vec(),
                format,
            })
        }
    }

    fn parse_field(
        &mut self,
        data: &[u8],
        offset: usize,
        format: &TlvFormat,
        depth: usize,
    ) -> Result<(TlvField, usize), &'static str> {
        if depth > 10 {
            return Err("Max nesting depth exceeded");
        }

        let (type_bytes, type_size) = self.read_type(data, offset, format)?;
        let length_offset = offset + type_size;

        let (length, length_size) = self.read_length(data, length_offset, format)?;
        let value_offset = length_offset + length_size;

        let value_end = value_offset + length as usize;
        if value_end > data.len() {
            return Err("Value exceeds data bounds");
        }

        let value = data[value_offset..value_end].to_vec();

        let mut field = TlvField {
            type_: type_bytes,
            length,
            value: value.clone(),
            type_offset: offset,
            length_offset,
            value_offset,
            children: Vec::new(),
            format: format.clone(),
        };

        if field.is_constructed() {
            let mut child_offset = 0;
            while child_offset < value.len() {
                match self.parse_field(&value, child_offset, format, depth + 1) {
                    Ok((child, new_offset)) => {
                        child_offset = new_offset;
                        field.children.push(child);
                    }
                    Err(_) => break,
                }
            }
        }

        Ok((field, value_end))
    }

    fn read_type(
        &self,
        data: &[u8],
        offset: usize,
        format: &TlvFormat,
    ) -> Result<(Vec<u8>, usize), &'static str> {
        match format {
            TlvFormat::Custom { type_size, .. } => {
                let size = *type_size as usize;
                if offset + size > data.len() {
                    return Err("Not enough data for type");
                }
                Ok((data[offset..offset + size].to_vec(), size))
            }
            TlvFormat::BerTlv | TlvFormat::EmvTlv => {
                if offset >= data.len() {
                    return Err("Not enough data for type");
                }
                let mut type_bytes = vec![data[offset]];
                let mut size = 1;

                if (data[offset] & 0x1F) == 0x1F {
                    loop {
                        if offset + size >= data.len() {
                            return Err("Not enough data for extended type");
                        }
                        type_bytes.push(data[offset + size]);
                        let b = data[offset + size];
                        size += 1;
                        if (b & 0x80) == 0 {
                            break;
                        }
                        if size > 4 {
                            return Err("Type field too long");
                        }
                    }
                }
                Ok((type_bytes, size))
            }
            TlvFormat::Standard => {
                if offset >= data.len() {
                    return Err("Not enough data for type");
                }
                Ok((vec![data[offset]], 1))
            }
        }
    }

    fn read_length(
        &self,
        data: &[u8],
        offset: usize,
        format: &TlvFormat,
    ) -> Result<(u64, usize), &'static str> {
        match format {
            TlvFormat::Custom {
                length_size,
                little_endian,
                ..
            } => {
                let size = *length_size as usize;
                if offset + size > data.len() {
                    return Err("Not enough data for length");
                }
                let mut bytes = [0u8; 8];
                for i in 0..size {
                    if *little_endian {
                        bytes[i] = data[offset + i];
                    } else {
                        bytes[size - 1 - i] = data[offset + i];
                    }
                }
                let length = if *little_endian {
                    u64::from_le_bytes(bytes)
                } else {
                    u64::from_be_bytes(bytes)
                };
                Ok((length, size))
            }
            TlvFormat::BerTlv => {
                if offset >= data.len() {
                    return Err("Not enough data for length");
                }
                let first_byte = data[offset];
                if first_byte < 0x80 {
                    Ok((first_byte as u64, 1))
                } else {
                    let num_bytes = (first_byte & 0x7F) as usize;
                    if num_bytes == 0 || num_bytes > 4 {
                        return Err("Invalid BER-TLV length");
                    }
                    if offset + 1 + num_bytes > data.len() {
                        return Err("Not enough data for extended length");
                    }
                    let mut length: u64 = 0;
                    for i in 0..num_bytes {
                        length = (length << 8) | data[offset + 1 + i] as u64;
                    }
                    Ok((length, 1 + num_bytes))
                }
            }
            TlvFormat::Standard | TlvFormat::EmvTlv => {
                if offset >= data.len() {
                    return Err("Not enough data for length");
                }
                Ok((data[offset] as u64, 1))
            }
        }
    }

    pub fn serialize(&self, structure: &TlvStructure) -> Vec<u8> {
        let mut result = Vec::new();
        for field in &structure.fields {
            self.serialize_field(field, &mut result);
        }
        result
    }

    fn serialize_field(&self, field: &TlvField, result: &mut Vec<u8>) {
        result.extend_from_slice(&field.type_);
        self.write_length(field.length, field.length_size(), field.format.clone(), result);
        if field.is_constructed() && !field.children.is_empty() {
            let mut child_data = Vec::new();
            for child in &field.children {
                self.serialize_field(child, &mut child_data);
            }
            result.extend_from_slice(&child_data);
        } else {
            result.extend_from_slice(&field.value);
        }
    }

    fn write_length(
        &self,
        length: u64,
        _length_size: usize,
        format: TlvFormat,
        result: &mut Vec<u8>,
    ) {
        match format {
            TlvFormat::Custom {
                length_size,
                little_endian,
                ..
            } => {
                let size = length_size as usize;
                let bytes = if little_endian {
                    length.to_le_bytes()
                } else {
                    length.to_be_bytes()
                };
                if little_endian {
                    result.extend_from_slice(&bytes[..size]);
                } else {
                    result.extend_from_slice(&bytes[8 - size..]);
                }
            }
            TlvFormat::BerTlv => {
                if length < 0x80 {
                    result.push(length as u8);
                } else if length <= 0xFF {
                    result.push(0x81);
                    result.push(length as u8);
                } else if length <= 0xFFFF {
                    result.push(0x82);
                    result.extend_from_slice(&(length as u16).to_be_bytes());
                } else if length <= 0xFFFFFF {
                    result.push(0x83);
                    result.extend_from_slice(&(length as u32).to_be_bytes()[1..]);
                } else {
                    result.push(0x84);
                    result.extend_from_slice(&(length as u32).to_be_bytes());
                }
            }
            TlvFormat::Standard | TlvFormat::EmvTlv => {
                result.push(length.min(0xFF) as u8);
            }
        }
    }

    pub fn validate_lengths(
        &self,
        structure: &TlvStructure,
    ) -> Vec<LengthValidationResult> {
        let mut results = Vec::new();
        for (i, field) in structure.fields.iter().enumerate() {
            self.validate_field_lengths(field, &[i], &mut results);
        }
        results
    }

    fn validate_field_lengths(
        &self,
        field: &TlvField,
        path: &[usize],
        results: &mut Vec<LengthValidationResult>,
    ) {
        let actual_length = if field.is_constructed() && !field.children.is_empty() {
            let mut total = 0;
            for child in &field.children {
                total += child.total_size();
            }
            total as u64
        } else {
            field.value.len() as u64
        };

        let is_valid = field.length == actual_length;
        results.push(LengthValidationResult {
            is_valid,
            field_path: path.to_vec(),
            expected_length: field.length,
            actual_length,
            auto_fixed: false,
        });

        for (i, child) in field.children.iter().enumerate() {
            let mut child_path = path.to_vec();
            child_path.push(i);
            self.validate_field_lengths(child, &child_path, results);
        }
    }

    pub fn fix_lengths(&self, structure: &mut TlvStructure) -> Vec<LengthValidationResult> {
        let mut results = Vec::new();
        for (i, field) in structure.fields.iter_mut().enumerate() {
            self.fix_field_lengths(field, &[i], &mut results);
        }
        results
    }

    fn fix_field_lengths(
        &self,
        field: &mut TlvField,
        path: &[usize],
        results: &mut Vec<LengthValidationResult>,
    ) {
        for (i, child) in field.children.iter_mut().enumerate() {
            let mut child_path = path.to_vec();
            child_path.push(i);
            self.fix_field_lengths(child, &child_path, results);
        }

        let actual_length = if field.is_constructed() && !field.children.is_empty() {
            let mut total = 0;
            for child in &field.children {
                total += child.total_size();
            }
            total as u64
        } else {
            field.value.len() as u64
        };

        let is_valid = field.length == actual_length;
        if !is_valid {
            field.length = actual_length;
        }

        results.push(LengthValidationResult {
            is_valid: true,
            field_path: path.to_vec(),
            expected_length: actual_length,
            actual_length,
            auto_fixed: !is_valid,
        });
    }

    pub fn mutate_tlv_aware(
        &mut self,
        data: &[u8],
    ) -> Option<(Vec<u8>, TlvStructure, TlvMutationAction, Vec<usize>)> {
        let structure = self.parse(data)?;
        let before_structure = structure.clone();

        let num_fields = Self::count_total_fields_static(&structure);
        if num_fields == 0 {
            return None;
        }

        let target_index = self.rng.gen_range(0..num_fields);
        let field_path = Self::get_field_path_by_index_static(&structure, target_index)?;

        let action = self.select_mutation_action();
        let mut structure_clone = structure.clone();

        let field_ref = Self::get_field_by_path_static(&structure_clone, &field_path)?;
        let old_length = field_ref.length;
        let old_value_len = field_ref.value.len();
        let is_constructed = field_ref.is_constructed();
        let type_len = field_ref.type_.len();
        let value_len = field_ref.value.len();
        let children_len = field_ref.children.len();
        let format = field_ref.format.clone();

        let rng = &mut self.rng;

        let field = Self::get_field_by_path_mut_static(&mut structure_clone, &field_path)?;

        match &action {
            TlvMutationAction::ModifyType => {
                if type_len > 0 {
                    let idx = rng.gen_range(0..type_len);
                    let bit = rng.gen_range(0..8);
                    field.type_[idx] ^= 1 << bit;
                }
            }
            TlvMutationAction::ModifyLength { .. } => {
                let delta: i64 = rng.gen_range(-10..=10);
                let new_length = (field.length as i64)
                    .saturating_add(delta)
                    .max(0) as u64;
                field.length = new_length;
            }
            TlvMutationAction::ModifyValue { .. } => {
                if value_len > 0 && !is_constructed {
                    let strategy = rng.gen_range(0..4);
                    match strategy {
                        0 => {
                            let num_flips = rng.gen_range(1..=8.min(value_len));
                            for _ in 0..num_flips {
                                let idx = rng.gen_range(0..value_len);
                                let bit = rng.gen_range(0..8);
                                field.value[idx] ^= 1 << bit;
                            }
                        }
                        1 => {
                            let idx = rng.gen_range(0..value_len);
                            field.value[idx] = !field.value[idx];
                        }
                        2 => {
                            let idx = rng.gen_range(0..value_len);
                            let delta: i16 = rng.gen_range(-128..=127);
                            field.value[idx] = field.value[idx].wrapping_add(delta as u8);
                        }
                        _ => {
                            let boundaries = [0x00, 0x01, 0x7F, 0x80, 0xFE, 0xFF];
                            let idx = rng.gen_range(0..value_len);
                            let boundary_idx = rng.gen_range(0..boundaries.len());
                            field.value[idx] = boundaries[boundary_idx];
                        }
                    }
                }
            }
            TlvMutationAction::TruncateValue { new_len } => {
                if !is_constructed {
                    let actual_new_len = (*new_len).min(value_len);
                    field.value.truncate(actual_new_len);
                }
            }
            TlvMutationAction::ExtendValue { additional_len } => {
                if !is_constructed {
                    let mut new_bytes = vec![0u8; *additional_len];
                    rng.fill_bytes(&mut new_bytes);
                    field.value.extend_from_slice(&new_bytes);
                }
            }
            TlvMutationAction::InsertBytes { offset, count } => {
                if !is_constructed {
                    let actual_offset = (*offset).min(value_len);
                    let mut new_bytes = vec![0u8; *count];
                    rng.fill_bytes(&mut new_bytes);
                    for (i, &b) in new_bytes.iter().enumerate() {
                        field.value.insert(actual_offset + i, b);
                    }
                }
            }
            TlvMutationAction::DeleteBytes { offset, count } => {
                if !is_constructed && value_len > *count {
                    let actual_offset = (*offset).min(value_len.saturating_sub(*count));
                    field.value.drain(actual_offset..actual_offset + count);
                }
            }
            TlvMutationAction::AddChild { child_type } => {
                if is_constructed {
                    let child_len = rng.gen_range(1..=32);
                    let mut child_value = vec![0u8; child_len];
                    rng.fill_bytes(&mut child_value);
                    let child = TlvField {
                        type_: child_type.clone(),
                        length: child_value.len() as u64,
                        value: child_value,
                        type_offset: 0,
                        length_offset: 0,
                        value_offset: 0,
                        children: Vec::new(),
                        format,
                    };
                    field.children.push(child);
                }
            }
            TlvMutationAction::RemoveChild { child_index } => {
                if children_len > 0 {
                    let actual_idx = (*child_index).min(children_len.saturating_sub(1));
                    field.children.remove(actual_idx);
                }
            }
        }

        let fix_results = self.fix_lengths(&mut structure_clone);
        let length_fixed = fix_results.iter().any(|r| r.auto_fixed);

        let new_length = Self::get_field_by_path_static(&structure_clone, &field_path)
            .map(|f| f.length)
            .unwrap_or(old_length);
        let new_value_len = Self::get_field_by_path_static(&structure_clone, &field_path)
            .map(|f| f.value.len())
            .unwrap_or(old_value_len);

        let final_action = match action {
            TlvMutationAction::ModifyLength { .. } => TlvMutationAction::ModifyLength {
                old_length,
                new_length,
            },
            TlvMutationAction::ModifyValue { .. } => TlvMutationAction::ModifyValue {
                old_len: old_value_len,
                new_len: new_value_len,
            },
            a => a,
        };

        self.log_mutation(
            &field_path,
            &final_action,
            Some(before_structure),
            Some(structure_clone.clone()),
            length_fixed,
            "TLV-aware mutation applied",
        );

        let result = self.serialize(&structure_clone);
        Some((result, structure_clone, final_action, field_path))
    }

    fn select_mutation_action(&mut self) -> TlvMutationAction {
        let actions = [
            (10, TlvMutationAction::ModifyType),
            (
                15,
                TlvMutationAction::ModifyLength {
                    old_length: 0,
                    new_length: 0,
                },
            ),
            (30, TlvMutationAction::ModifyValue {
                old_len: 0,
                new_len: 0,
            }),
            (10, TlvMutationAction::TruncateValue { new_len: 0 }),
            (10, TlvMutationAction::ExtendValue { additional_len: 0 }),
            (8, TlvMutationAction::InsertBytes {
                offset: 0,
                count: 0,
            }),
            (8, TlvMutationAction::DeleteBytes {
                offset: 0,
                count: 0,
            }),
            (5, TlvMutationAction::AddChild {
                child_type: Vec::new(),
            }),
            (4, TlvMutationAction::RemoveChild { child_index: 0 }),
        ];

        let total: u32 = actions.iter().map(|(w, _)| *w).sum();
        let mut r = self.rng.gen_range(0..total);

        for (weight, action) in &actions {
            if r < *weight {
                return match action {
                    TlvMutationAction::ModifyLength { .. } => TlvMutationAction::ModifyLength {
                        old_length: 0,
                        new_length: self.rng.gen_range(0..=256),
                    },
                    TlvMutationAction::TruncateValue { .. } => TlvMutationAction::TruncateValue {
                        new_len: self.rng.gen_range(0..=32),
                    },
                    TlvMutationAction::ExtendValue { .. } => TlvMutationAction::ExtendValue {
                        additional_len: self.rng.gen_range(1..=64),
                    },
                    TlvMutationAction::InsertBytes { .. } => TlvMutationAction::InsertBytes {
                        offset: self.rng.gen_range(0..=100),
                        count: self.rng.gen_range(1..=16),
                    },
                    TlvMutationAction::DeleteBytes { .. } => TlvMutationAction::DeleteBytes {
                        offset: self.rng.gen_range(0..=100),
                        count: self.rng.gen_range(1..=16),
                    },
                    TlvMutationAction::AddChild { .. } => TlvMutationAction::AddChild {
                        child_type: vec![self.rng.gen::<u8>() | 0x20],
                    },
                    TlvMutationAction::RemoveChild { .. } => TlvMutationAction::RemoveChild {
                        child_index: self.rng.gen_range(0..=10),
                    },
                    a => a.clone(),
                };
            }
            r -= weight;
        }

        TlvMutationAction::ModifyValue {
            old_len: 0,
            new_len: 0,
        }
    }

    #[allow(dead_code)]
    fn count_total_fields(&self, structure: &TlvStructure) -> usize {
        let mut count = 0;
        for field in &structure.fields {
            count += self.count_fields_recursive(field);
        }
        count
    }

    #[allow(dead_code)]
    fn count_fields_recursive(&self, field: &TlvField) -> usize {
        let mut count = 1;
        for child in &field.children {
            count += self.count_fields_recursive(child);
        }
        count
    }

    #[allow(dead_code)]
    fn get_field_path_by_index(
        &self,
        structure: &TlvStructure,
        target_index: usize,
    ) -> Option<Vec<usize>> {
        let mut current = 0;
        for (i, field) in structure.fields.iter().enumerate() {
            if let Some(path) =
                self.find_field_path_by_index_recursive(field, &[i], target_index, &mut current)
            {
                return Some(path);
            }
        }
        None
    }

    #[allow(dead_code)]
    fn find_field_path_by_index_recursive(
        &self,
        field: &TlvField,
        path: &[usize],
        target_index: usize,
        current: &mut usize,
    ) -> Option<Vec<usize>> {
        if *current == target_index {
            return Some(path.to_vec());
        }
        *current += 1;

        for (i, child) in field.children.iter().enumerate() {
            let mut child_path = path.to_vec();
            child_path.push(i);
            if let Some(found) = self.find_field_path_by_index_recursive(
                child,
                &child_path,
                target_index,
                current,
            ) {
                return Some(found);
            }
        }
        None
    }

    #[allow(dead_code)]
    fn get_field_by_path<'a>(
        &'a self,
        structure: &'a TlvStructure,
        path: &[usize],
    ) -> Option<&'a TlvField> {
        if path.is_empty() {
            return None;
        }
        let mut current = &structure.fields[path[0]];
        for &idx in path.iter().skip(1) {
            current = &current.children[idx];
        }
        Some(current)
    }

    #[allow(dead_code)]
    fn get_field_by_path_mut<'a>(
        &'a mut self,
        structure: &'a mut TlvStructure,
        path: &[usize],
    ) -> Option<&'a mut TlvField> {
        if path.is_empty() {
            return None;
        }
        let mut current = &mut structure.fields[path[0]];
        for &idx in path.iter().skip(1) {
            current = &mut current.children[idx];
        }
        Some(current)
    }

    fn count_total_fields_static(structure: &TlvStructure) -> usize {
        let mut count = 0;
        for field in &structure.fields {
            count += Self::count_fields_recursive_static(field);
        }
        count
    }

    fn count_fields_recursive_static(field: &TlvField) -> usize {
        let mut count = 1;
        for child in &field.children {
            count += Self::count_fields_recursive_static(child);
        }
        count
    }

    fn get_field_path_by_index_static(
        structure: &TlvStructure,
        target_index: usize,
    ) -> Option<Vec<usize>> {
        let mut current = 0;
        for (i, field) in structure.fields.iter().enumerate() {
            if let Some(path) = Self::find_field_path_by_index_recursive_static(
                field,
                &[i],
                target_index,
                &mut current,
            ) {
                return Some(path);
            }
        }
        None
    }

    fn find_field_path_by_index_recursive_static(
        field: &TlvField,
        path: &[usize],
        target_index: usize,
        current: &mut usize,
    ) -> Option<Vec<usize>> {
        if *current == target_index {
            return Some(path.to_vec());
        }
        *current += 1;

        for (i, child) in field.children.iter().enumerate() {
            let mut child_path = path.to_vec();
            child_path.push(i);
            if let Some(found) = Self::find_field_path_by_index_recursive_static(
                child,
                &child_path,
                target_index,
                current,
            ) {
                return Some(found);
            }
        }
        None
    }

    fn get_field_by_path_static<'a>(
        structure: &'a TlvStructure,
        path: &[usize],
    ) -> Option<&'a TlvField> {
        if path.is_empty() {
            return None;
        }
        let mut current = &structure.fields[path[0]];
        for &idx in path.iter().skip(1) {
            current = &current.children[idx];
        }
        Some(current)
    }

    fn get_field_by_path_mut_static<'a>(
        structure: &'a mut TlvStructure,
        path: &[usize],
    ) -> Option<&'a mut TlvField> {
        if path.is_empty() {
            return None;
        }
        let mut current = &mut structure.fields[path[0]];
        for &idx in path.iter().skip(1) {
            current = &mut current.children[idx];
        }
        Some(current)
    }

    pub fn log_mutation(
        &mut self,
        field_path: &[usize],
        action: &TlvMutationAction,
        before_structure: Option<TlvStructure>,
        after_structure: Option<TlvStructure>,
        length_fixed: bool,
        notes: &str,
    ) {
        let entry = TlvMutationLogEntry {
            timestamp: chrono::Utc::now(),
            field_path: field_path.to_vec(),
            action: action.clone(),
            before_structure,
            after_structure,
            length_fixed,
            notes: notes.to_string(),
        };
        self.mutation_log.add_entry(entry);
    }

    pub fn mutate_with_length_mismatch(&mut self, data: &[u8]) -> Option<Vec<u8>> {
        let mut structure = self.parse(data)?;
        let before_structure = structure.clone();

        if structure.fields.is_empty() {
            return None;
        }

        let field_idx = self.rng.gen_range(0..structure.fields.len());
        let field = &mut structure.fields[field_idx];

        let old_length = field.length;
        let delta: i64 = self.rng.gen_range(1..=100);
        field.length = (field.length as i64 + delta).max(0) as u64;

        self.log_mutation(
            &[field_idx],
            &TlvMutationAction::ModifyLength {
                old_length,
                new_length: field.length,
            },
            Some(before_structure),
            Some(structure.clone()),
            false,
            "Intentional length mismatch mutation",
        );

        Some(self.serialize(&structure))
    }

    pub fn dump_log(&self) -> String {
        let mut result = String::new();
        result.push_str("=== TLV Mutation Log ===\n");
        result.push_str(&format!("Total entries: {}\n\n", self.mutation_log.entries.len()));

        for (i, entry) in self.mutation_log.entries.iter().enumerate() {
            result.push_str(&format!("Entry {}: {}\n", i, entry.timestamp));
            result.push_str(&format!(
                "  Field path: {:?}\n",
                entry.field_path
            ));
            result.push_str(&format!("  Action: {:?}\n", entry.action));
            result.push_str(&format!("  Length fixed: {}\n", entry.length_fixed));
            if !entry.notes.is_empty() {
                result.push_str(&format!("  Notes: {}\n", entry.notes));
            }
            result.push('\n');
        }
        result
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_parse_standard_tlv() {
        let mut parser = TlvParser::new(42);
        let data = vec![0x01, 0x03, 0x11, 0x22, 0x33];
        let structure = parser.try_parse_format(&data, TlvFormat::Standard).unwrap();

        assert_eq!(structure.fields.len(), 1);
        assert_eq!(structure.fields[0].type_, vec![0x01]);
        assert_eq!(structure.fields[0].length, 3);
        assert_eq!(structure.fields[0].value, vec![0x11, 0x22, 0x33]);
    }

    #[test]
    fn test_parse_ber_tlv() {
        let mut parser = TlvParser::new(42);
        let data = vec![0x20, 0x03, 0x01, 0x01, 0xFF];
        let structure = parser.try_parse_format(&data, TlvFormat::BerTlv).unwrap();

        assert_eq!(structure.fields.len(), 1);
        assert!(structure.fields[0].is_constructed());
        assert_eq!(structure.fields[0].children.len(), 1);
        assert_eq!(structure.fields[0].children[0].type_, vec![0x01]);
        assert_eq!(structure.fields[0].children[0].value, vec![0xFF]);
    }

    #[test]
    fn test_serialize_tlv() {
        let parser = TlvParser::new(42);
        let data = vec![0x01, 0x03, 0x11, 0x22, 0x33];
        let mut structure = parser
            .try_parse_format(&data, TlvFormat::Standard)
            .unwrap();
        let serialized = parser.serialize(&structure);
        assert_eq!(serialized, data);
    }

    #[test]
    fn test_tlv_aware_mutation() {
        let mut parser = TlvParser::new(42);
        let data = vec![0x01, 0x03, 0x11, 0x22, 0x33];

        let (result, structure, action, path) = parser.mutate_tlv_aware(&data).unwrap();

        assert_eq!(path, vec![0]);

        let validation = parser.validate_lengths(&structure);
        assert!(validation.iter().all(|v| v.is_valid));

        let mut test_structure = structure.clone();
        let fix_results = parser.fix_lengths(&mut test_structure);
        assert!(!fix_results.iter().any(|v| v.auto_fixed));
    }

    #[test]
    fn test_length_validation_and_fix() {
        let parser = TlvParser::new(42);
        let mut structure = TlvStructure {
            fields: vec![TlvField {
                type_: vec![0x01],
                length: 10,
                value: vec![0x11, 0x22, 0x33],
                type_offset: 0,
                length_offset: 1,
                value_offset: 2,
                children: Vec::new(),
                format: TlvFormat::Standard,
            }],
            raw_data: Vec::new(),
            format: TlvFormat::Standard,
        };

        let validation = parser.validate_lengths(&structure);
        assert!(!validation[0].is_valid);
        assert_eq!(validation[0].expected_length, 10);
        assert_eq!(validation[0].actual_length, 3);

        let fix_results = parser.fix_lengths(&mut structure);
        assert!(fix_results[0].auto_fixed);
        assert_eq!(structure.fields[0].length, 3);
    }

    #[test]
    fn test_nested_tlv() {
        let mut parser = TlvParser::new(42);
        let data = vec![
            0x20, 0x08,
            0x01, 0x02, 0x11, 0x22,
            0x02, 0x02, 0x33, 0x44,
        ];
        let structure = parser.try_parse_format(&data, TlvFormat::BerTlv).unwrap();

        assert_eq!(structure.fields.len(), 1);
        assert_eq!(structure.fields[0].children.len(), 2);
        assert_eq!(structure.fields[0].children[0].type_, vec![0x01]);
        assert_eq!(structure.fields[0].children[1].value, vec![0x33, 0x44]);
    }

    #[test]
    fn test_custom_format() {
        let mut parser = TlvParser::new(42);
        parser.set_endian(LengthFieldEndian::LittleEndian);
        let format = TlvFormat::Custom {
            type_size: 2,
            length_size: 2,
            little_endian: true,
        };
        let data = vec![0x01, 0x00, 0x03, 0x00, 0x11, 0x22, 0x33];
        let structure = parser.try_parse_format(&data, format.clone()).unwrap();

        assert_eq!(structure.fields[0].type_, vec![0x01, 0x00]);
        assert_eq!(structure.fields[0].length, 3);
        assert_eq!(structure.fields[0].value, vec![0x11, 0x22, 0x33]);
    }

    #[test]
    fn test_mutation_log() {
        let mut parser = TlvParser::new(42);
        let data = vec![0x01, 0x03, 0x11, 0x22, 0x33];

        let _ = parser.mutate_tlv_aware(&data);

        assert!(parser.mutation_log.entries.len() >= 1);
        let log_dump = parser.dump_log();
        assert!(log_dump.contains("TLV Mutation Log"));
    }

    #[test]
    fn test_length_mismatch_mutation() {
        let mut parser = TlvParser::new(42);
        let data = vec![0x01, 0x03, 0x11, 0x22, 0x33];

        let result = parser.mutate_with_length_mismatch(&data).unwrap();
        let structure = parser.try_parse_format(&result, TlvFormat::Standard).unwrap();

        let validation = parser.validate_lengths(&structure);
        assert!(!validation[0].is_valid);
    }
}
