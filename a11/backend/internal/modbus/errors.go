package modbus

import "errors"

var (
	// ErrInsufficientData 数据不足错误
	ErrInsufficientData = errors.New("insufficient data")
	// ErrUnsupportedDataType 不支持的数据类型错误
	ErrUnsupportedDataType = errors.New("unsupported data type")
	// ErrClientNotConnected 客户端未连接错误
	ErrClientNotConnected = errors.New("modbus client not connected")
	// ErrInvalidAddress 无效的地址错误
	ErrInvalidAddress = errors.New("invalid register address")
	// ErrInvalidQuantity 无效的数量错误
	ErrInvalidQuantity = errors.New("invalid register quantity")
	// ErrSimulatorStopped 模拟器已停止错误
	ErrSimulatorStopped = errors.New("simulator stopped")
)
