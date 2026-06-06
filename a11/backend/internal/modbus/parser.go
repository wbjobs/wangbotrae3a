package modbus

import (
	"encoding/binary"
	"math"
)

// ByteOrder 定义字节序类型
type ByteOrder int

const (
	// BigEndian 大端字节序（高字节在前）
	BigEndian ByteOrder = iota
	// LittleEndian 小端字节序（低字节在前）
	LittleEndian
)

// Parser 数据解析器接口
type Parser interface {
	// ToUint16 将 uint16 数组转换为 uint16
	ToUint16(data []uint16, byteOrder ByteOrder) (uint16, error)
	// ToInt16 将 uint16 数组转换为 int16
	ToInt16(data []uint16, byteOrder ByteOrder) (int16, error)
	// ToUint32 将 uint16 数组转换为 uint32
	ToUint32(data []uint16, byteOrder ByteOrder) (uint32, error)
	// ToInt32 将 uint16 数组转换为 int32
	ToInt32(data []uint16, byteOrder ByteOrder) (int32, error)
	// ToFloat32 将 uint16 数组转换为 float32
	ToFloat32(data []uint16, byteOrder ByteOrder) (float32, error)
	// ToFloat64 将 uint16 数组转换为 float64
	ToFloat64(data []uint16, byteOrder ByteOrder) (float64, error)
}

// DataParser 数据解析器实现
type DataParser struct{}

// NewDataParser 创建新的数据解析器
func NewDataParser() *DataParser {
	return &DataParser{}
}

// ToUint16 将 uint16 数组转换为 uint16
// data: 输入的 uint16 数组，长度必须为 1
// byteOrder: 字节序（对于单个 uint16 无影响，但为了接口一致性保留）
func (p *DataParser) ToUint16(data []uint16, byteOrder ByteOrder) (uint16, error) {
	if len(data) < 1 {
		return 0, ErrInsufficientData
	}
	return data[0], nil
}

// ToInt16 将 uint16 数组转换为 int16
// data: 输入的 uint16 数组，长度必须为 1
func (p *DataParser) ToInt16(data []uint16, byteOrder ByteOrder) (int16, error) {
	if len(data) < 1 {
		return 0, ErrInsufficientData
	}
	return int16(data[0]), nil
}

// ToUint32 将 uint16 数组转换为 uint32
// data: 输入的 uint16 数组，长度必须为 2
// byteOrder: 决定两个寄存器的顺序
//   - BigEndian: data[0] 为高16位，data[1] 为低16位
//   - LittleEndian: data[0] 为低16位，data[1] 为高16位
func (p *DataParser) ToUint32(data []uint16, byteOrder ByteOrder) (uint32, error) {
	if len(data) < 2 {
		return 0, ErrInsufficientData
	}

	buf := make([]byte, 4)
	if byteOrder == BigEndian {
		binary.BigEndian.PutUint16(buf[0:2], data[0])
		binary.BigEndian.PutUint16(buf[2:4], data[1])
		return binary.BigEndian.Uint32(buf), nil
	}

	binary.LittleEndian.PutUint16(buf[0:2], data[0])
	binary.LittleEndian.PutUint16(buf[2:4], data[1])
	return binary.LittleEndian.Uint32(buf), nil
}

// ToInt32 将 uint16 数组转换为 int32
// data: 输入的 uint16 数组，长度必须为 2
func (p *DataParser) ToInt32(data []uint16, byteOrder ByteOrder) (int32, error) {
	val, err := p.ToUint32(data, byteOrder)
	if err != nil {
		return 0, err
	}
	return int32(val), nil
}

// ToFloat32 将 uint16 数组转换为 float32（IEEE 754 单精度浮点数）
// data: 输入的 uint16 数组，长度必须为 2
// byteOrder: 决定两个寄存器的顺序
//   - BigEndian: data[0] 为高16位，data[1] 为低16位（标准 Modbus 浮点顺序）
//   - LittleEndian: data[0] 为低16位，data[1] 为高16位
func (p *DataParser) ToFloat32(data []uint16, byteOrder ByteOrder) (float32, error) {
	if len(data) < 2 {
		return 0, ErrInsufficientData
	}

	buf := make([]byte, 4)
	if byteOrder == BigEndian {
		binary.BigEndian.PutUint16(buf[0:2], data[0])
		binary.BigEndian.PutUint16(buf[2:4], data[1])
		bits := binary.BigEndian.Uint32(buf)
		return math.Float32frombits(bits), nil
	}

	binary.LittleEndian.PutUint16(buf[0:2], data[0])
	binary.LittleEndian.PutUint16(buf[2:4], data[1])
	bits := binary.LittleEndian.Uint32(buf)
	return math.Float32frombits(bits), nil
}

// ToFloat64 将 uint16 数组转换为 float64（IEEE 754 双精度浮点数）
// data: 输入的 uint16 数组，长度必须为 4
// byteOrder: 决定四个寄存器的顺序
func (p *DataParser) ToFloat64(data []uint16, byteOrder ByteOrder) (float64, error) {
	if len(data) < 4 {
		return 0, ErrInsufficientData
	}

	buf := make([]byte, 8)
	if byteOrder == BigEndian {
		for i := 0; i < 4; i++ {
			binary.BigEndian.PutUint16(buf[i*2:(i+1)*2], data[i])
		}
		bits := binary.BigEndian.Uint64(buf)
		return math.Float64frombits(bits), nil
	}

	for i := 0; i < 4; i++ {
		binary.LittleEndian.PutUint16(buf[i*2:(i+1)*2], data[i])
	}
	bits := binary.LittleEndian.Uint64(buf)
	return math.Float64frombits(bits), nil
}

// ParseByDataType 根据数据类型解析 uint16 数组
// dataType: 目标数据类型 ("uint16", "int16", "uint32", "int32", "float32", "float64")
// 返回 float64 类型以便统一处理
func (p *DataParser) ParseByDataType(data []uint16, dataType string, byteOrder ByteOrder) (float64, error) {
	switch dataType {
	case "uint16":
		val, err := p.ToUint16(data, byteOrder)
		if err != nil {
			return 0, err
		}
		return float64(val), nil
	case "int16":
		val, err := p.ToInt16(data, byteOrder)
		if err != nil {
			return 0, err
		}
		return float64(val), nil
	case "uint32":
		val, err := p.ToUint32(data, byteOrder)
		if err != nil {
			return 0, err
		}
		return float64(val), nil
	case "int32":
		val, err := p.ToInt32(data, byteOrder)
		if err != nil {
			return 0, err
		}
		return float64(val), nil
	case "float32":
		val, err := p.ToFloat32(data, byteOrder)
		if err != nil {
			return 0, err
		}
		return float64(val), nil
	case "float64":
		val, err := p.ToFloat64(data, byteOrder)
		if err != nil {
			return 0, err
		}
		return val, nil
	default:
		return 0, ErrUnsupportedDataType
	}
}

// Uint16ToBytes 将 uint16 转换为字节数组
func Uint16ToBytes(val uint16, byteOrder ByteOrder) []byte {
	buf := make([]byte, 2)
	if byteOrder == BigEndian {
		binary.BigEndian.PutUint16(buf, val)
	} else {
		binary.LittleEndian.PutUint16(buf, val)
	}
	return buf
}

// BytesToUint16 将字节数组转换为 uint16
func BytesToUint16(buf []byte, byteOrder ByteOrder) (uint16, error) {
	if len(buf) < 2 {
		return 0, ErrInsufficientData
	}
	if byteOrder == BigEndian {
		return binary.BigEndian.Uint16(buf), nil
	}
	return binary.LittleEndian.Uint16(buf), nil
}

// Float32ToUint16s 将 float32 转换为 uint16 数组
func Float32ToUint16s(val float32, byteOrder ByteOrder) []uint16 {
	bits := math.Float32bits(val)
	buf := make([]byte, 4)
	if byteOrder == BigEndian {
		binary.BigEndian.PutUint32(buf, bits)
	} else {
		binary.LittleEndian.PutUint32(buf, bits)
	}
	return []uint16{
		binary.BigEndian.Uint16(buf[0:2]),
		binary.BigEndian.Uint16(buf[2:4]),
	}
}
