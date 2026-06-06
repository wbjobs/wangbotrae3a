package quic

import (
	"context"
	"crypto/rand"
	"crypto/rsa"
	"crypto/tls"
	"crypto/x509"
	"encoding/pem"
	"fmt"
	"math/big"
	"sync"
	"time"

	"github.com/quic-go/quic-go"
	"github.com/bim-platform/go-service/internal/scenegraph"
	"github.com/bim-platform/go-service/internal/crdt"
)

const (
	ALPN = "bim-quic/1.0"
)

type QUICServer struct {
	addr      string
	listener  quic.Listener
	scenes    map[string]*scenegraph.SceneGraph
	conns     map[string]*QUICConnection
	mu        sync.RWMutex
	ctx       context.Context
	cancel    context.CancelFunc
}

type QUICConnection struct {
	conn       quic.Connection
	sessionID  string
	userID     string
	sceneID    string
	streams    map[quic.StreamID]quic.Stream
	mu         sync.RWMutex
	metrics    ChannelMetrics
	sequence   uint64
	lastPing   time.Time
}

func NewQUICServer(addr string, scenes map[string]*scenegraph.SceneGraph) *QUICServer {
	ctx, cancel := context.WithCancel(context.Background())
	return &QUICServer{
		addr:   addr,
		scenes: scenes,
		conns:  make(map[string]*QUICConnection),
		ctx:    ctx,
		cancel: cancel,
	}
}

func (s *QUICServer) Start() error {
	tlsConfig, err := generateTLSConfig()
	if err != nil {
		return err
	}

	listener, err := quic.ListenAddr(s.addr, tlsConfig, &quic.Config{
		Allow0RTT:       true,
		EnableDatagrams: true,
		MaxIdleTimeout:  60 * time.Second,
		KeepAlivePeriod: 10 * time.Second,
	})
	if err != nil {
		return err
	}

	s.listener = listener
	fmt.Printf("QUIC server listening on %s\n", s.addr)

	go s.acceptLoop()
	return nil
}

func (s *QUICServer) acceptLoop() {
	for {
		conn, err := s.listener.Accept(s.ctx)
		if err != nil {
			select {
			case <-s.ctx.Done():
				return
			default:
				fmt.Printf("QUIC accept error: %v\n", err)
				continue
			}
		}

		go s.handleConnection(conn)
	}
}

func (s *QUICServer) handleConnection(conn quic.Connection) {
	qConn := &QUICConnection{
		conn:     conn,
		streams:  make(map[quic.StreamID]quic.Stream),
		sequence: 0,
		lastPing: time.Now(),
	}

	s.mu.Lock()
	s.conns[conn.RemoteAddr().String()] = qConn
	s.mu.Unlock()

	defer func() {
		s.mu.Lock()
		delete(s.conns, conn.RemoteAddr().String())
		s.mu.Unlock()
		conn.CloseWithError(0, "")
	}()

	for {
		stream, err := conn.AcceptStream(s.ctx)
		if err != nil {
			return
		}
		go s.handleStream(qConn, stream)
	}
}

func (s *QUICServer) handleStream(qConn *QUICConnection, stream quic.Stream) {
	buf := make([]byte, 65536)

	for {
		n, err := stream.Read(buf)
		if err != nil {
			return
		}

		data := buf[:n]
		s.processPacket(qConn, data, stream)
	}
}

func (s *QUICServer) processPacket(qConn *QUICConnection, data []byte, stream quic.Stream) {
	var header PacketHeader
	if err := DecodePacket(data, &header); err != nil {
		return
	}

	qConn.metrics.LastPacketTime = time.Now()
	qConn.metrics.BytesReceived += uint64(len(data))

	switch header.Type {
	case PacketTypeHello:
		s.handleHello(qConn, data, stream)
	case PacketTypeOperation:
		s.handleOperation(qConn, data, stream)
	case PacketTypeBatch:
		s.handleBatch(qConn, data, stream)
	case PacketTypePing:
		s.handlePing(qConn, header, stream)
	case PacketTypeLatencyProbe:
		s.handleLatencyProbe(qConn, header, data, stream)
	}
}

func (s *QUICServer) handleHello(qConn *QUICConnection, data []byte, stream quic.Stream) {
	var hello HelloPacket
	if err := DecodePacket(data, &hello); err != nil {
		return
	}

	qConn.mu.Lock()
	qConn.userID = hello.UserID
	qConn.sceneID = hello.SceneID
	qConn.sessionID = hello.SessionID
	qConn.mu.Unlock()

	resp := &AckPacket{
		PacketHeader: PacketHeader{
			Type:      PacketTypeAck,
			Sequence:  qConn.nextSequence(),
			Timestamp: time.Now().UnixNano(),
			SessionID: hello.SessionID,
		},
		AckSequence: hello.Sequence,
		Success:     true,
	}

	sendPacket(stream, resp)
}

func (s *QUICServer) handleOperation(qConn *QUICConnection, data []byte, stream quic.Stream) {
	var opPacket OperationPacket
	if err := DecodePacket(data, &opPacket); err != nil {
		return
	}

	applied := 0
	s.mu.RLock()
	scene, sceneOk := s.scenes[qConn.sceneID]
	s.mu.RUnlock()

	if sceneOk {
		for _, op := range opPacket.Operations {
			crdtOp := convertToCrdtOperation(op)
			if err := scene.ApplyOperation(crdtOp); err == nil {
				applied++
			}
		}
	}

	resp := &SyncResponsePacket{
		PacketHeader: PacketHeader{
			Type:      PacketTypeSyncResponse,
			Sequence:  qConn.nextSequence(),
			Timestamp: time.Now().UnixNano(),
			SessionID: qConn.sessionID,
		},
		Success:      applied > 0,
		AppliedCount: applied,
		NewVersion:   0,
	}

	sendPacket(stream, resp)
}

func (s *QUICServer) handleBatch(qConn *QUICConnection, data []byte, stream quic.Stream) {
	var batchPacket BatchPacket
	if err := DecodePacket(data, &batchPacket); err != nil {
		return
	}

	applied := 0
	conflicts := 0

	s.mu.RLock()
	scene, sceneOk := s.scenes[qConn.sceneID]
	s.mu.RUnlock()

	if sceneOk {
		for _, op := range batchPacket.Operations {
			crdtOp := convertToCrdtOperation(op)
			if err := scene.ApplyOperation(crdtOp); err == nil {
				applied++
			} else {
				conflicts++
			}
		}
	}

	newVersion := int64(0)
	if sceneOk {
		newVersion = scene.Version
	}

	resp := &SyncResponsePacket{
		PacketHeader: PacketHeader{
			Type:      PacketTypeSyncResponse,
			Sequence:  qConn.nextSequence(),
			Timestamp: time.Now().UnixNano(),
			SessionID: qConn.sessionID,
		},
		Success:        applied > 0,
		AppliedCount:   applied,
		ConflictCount:  conflicts,
		NewVersion:     newVersion,
	}

	sendPacket(stream, resp)
}

func (s *QUICServer) handlePing(qConn *QUICConnection, header PacketHeader, stream quic.Stream) {
	resp := &PacketHeader{
		Type:      PacketTypePong,
		Sequence:  qConn.nextSequence(),
		Timestamp: time.Now().UnixNano(),
		SessionID: header.SessionID,
	}
	sendPacket(stream, resp)
}

func (s *QUICServer) handleLatencyProbe(qConn *QUICConnection, header PacketHeader, data []byte, stream quic.Stream) {
	var probe LatencyProbe
	if err := DecodePacket(data, &probe); err != nil {
		return
	}

	rtt := time.Since(time.Unix(0, header.Timestamp))
	qConn.metrics.UpdateRTT(rtt)

	resp := &probe
	resp.Type = PacketTypeLatencyProbe
	resp.Timestamp = time.Now().UnixNano()
	sendPacket(stream, resp)
}

func (s *QUICServer) Stop() {
	s.cancel()
	if s.listener != nil {
		s.listener.Close()
	}
}

func (q *QUICConnection) nextSequence() uint64 {
	q.mu.Lock()
	defer q.mu.Unlock()
	q.sequence++
	return q.sequence
}

func sendPacket(stream quic.Stream, v interface{}) error {
	data, err := EncodePacket(v)
	if err != nil {
		return err
	}
	_, err = stream.Write(data)
	return err
}

func convertToCrdtOperation(op OperationData) *crdt.Operation {
	vc := crdt.NewVectorClock()
	for k, v := range op.VectorClock {
		for i := int64(0); i < v; i++ {
			vc.Increment(k)
		}
	}

	return &crdt.Operation{
		ID:          op.ID,
		Type:        op.Type,
		ComponentID: op.ComponentID,
		UserID:      "",
		Timestamp:   op.Timestamp,
		VectorClock: vc,
		Payload:     convertPayload(op.Payload),
	}
}

func convertPayload(payload map[string]interface{}) interface{} {
	if payload == nil {
		return nil
	}

	if transform, ok := payload["transform"]; ok {
		if t, ok := transform.(map[string]interface{}); ok {
			result := &scenegraph.UpdateTransformPayload{}
			if pos, ok := t["position"].([]interface{}); ok && len(pos) == 3 {
				for i, v := range pos {
					if f, ok := v.(float64); ok {
						result.Transform.Position[i] = f
					}
				}
			}
			if rot, ok := t["rotation"].([]interface{}); ok && len(rot) == 4 {
				for i, v := range rot {
					if f, ok := v.(float64); ok {
						result.Transform.Rotation[i] = f
					}
				}
			}
			if scale, ok := t["scale"].([]interface{}); ok && len(scale) == 3 {
				for i, v := range scale {
					if f, ok := v.(float64); ok {
						result.Transform.Scale[i] = f
					}
				}
			}
			return result
		}
	}

	if props, ok := payload["properties"]; ok {
		if p, ok := props.(map[string]interface{}); ok {
			result := &scenegraph.UpdatePropertiesPayload{
				Properties: make(map[string]string),
			}
			for k, v := range p {
				if s, ok := v.(string); ok {
					result.Properties[k] = s
				}
			}
			return result
		}
	}

	if visible, ok := payload["visible"]; ok {
		if v, ok := visible.(bool); ok {
			return &scenegraph.SetVisibilityPayload{Visible: v}
		}
	}

	return payload
}

func generateTLSConfig() (*tls.Config, error) {
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		return nil, err
	}

	template := x509.Certificate{
		SerialNumber: big.NewInt(1),
		NotBefore:    time.Now(),
		NotAfter:     time.Now().Add(365 * 24 * time.Hour),
		KeyUsage:     x509.KeyUsageCertSign | x509.KeyUsageDigitalSignature,
		ExtKeyUsage:  []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth},
	}

	certDER, err := x509.CreateCertificate(rand.Reader, &template, &template, &key.PublicKey, key)
	if err != nil {
		return nil, err
	}

	keyPEM := pem.EncodeToMemory(&pem.Block{Type: "RSA PRIVATE KEY", Bytes: x509.MarshalPKCS1PrivateKey(key)})
	certPEM := pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: certDER})

	tlsCert, err := tls.X509KeyPair(certPEM, keyPEM)
	if err != nil {
		return nil, err
	}

	return &tls.Config{
		Certificates: []tls.Certificate{tlsCert},
		NextProtos:   []string{ALPN},
	}, nil
}
