package p2p

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"fmt"
	"log"
	"sync"
	"time"

	"github.com/libp2p/go-libp2p"
	dht "github.com/libp2p/go-libp2p-kad-dht"
	"github.com/libp2p/go-libp2p/core/crypto"
	"github.com/libp2p/go-libp2p/core/host"
	"github.com/libp2p/go-libp2p/core/network"
	"github.com/libp2p/go-libp2p/core/peer"
	"github.com/libp2p/go-libp2p/core/protocol"
	"github.com/libp2p/go-libp2p/p2p/discovery/mdns"
	"github.com/libp2p/go-libp2p/p2p/net/connmgr"
	"github.com/libp2p/go-libp2p/p2p/protocol/ping"
	"github.com/libp2p/go-libp2p/p2p/protocol/pubsub"
	"github.com/libp2p/go-libp2p/p2p/transport/tcp"
	"github.com/libp2p/go-libp2p/p2p/transport/websocket"
	"github.com/multiformats/go-multiaddr"

	"academia-p2p/pkg/types"
)

const (
	ProtocolID    protocol.ID = "/academia-p2p/1.0.0"
	PubSubTopic   string      = "academia-papers"
	MDNSNamespace string      = "academia-p2p"
)

var DefaultBootstrapPeers []multiaddr.Multiaddr

func init() {
	for _, s := range []string{
		"/dnsaddr/bootstrap.libp2p.io/p2p/QmNnooDuWbfWkvdnh9jSAiF5ME3QTht6oaFb2t3GCwGoQi",
		"/dnsaddr/bootstrap.libp2p.io/p2p/QmQCU2EcMqAqQPR2i9bChDtGNJchTbq5TbXJJ16u19uLTa",
		"/dnsaddr/bootstrap.libp2p.io/p2p/QmbLHAnMoJPWSCR5Zhtx6BHJX9KiKNN6tpvbUcqanj75Nb",
		"/dnsaddr/bootstrap.libp2p.io/p2p/QmcZf59bWwK5XFi76CZX8cbJ4BhTzzA3gU1ZjYZcYW3dwt",
	} {
		ma, err := multiaddr.NewMultiaddr(s)
		if err != nil {
			log.Printf("Warning: failed to parse bootstrap peer %s: %v", s, err)
			continue
		}
		DefaultBootstrapPeers = append(DefaultBootstrapPeers, ma)
	}
}

type BootstrapConfig struct {
	Peers       []string
	IsSeed      bool
	Period      time.Duration
	Timeout     time.Duration
}

type Node struct {
	Host       host.Host
	DHT        *dht.IpfsDHT
	PubSub     *pubsub.PubSub
	Topic      *pubsub.Topic
	Sub        *pubsub.Subscription
	ctx        context.Context
	cancel     context.CancelFunc
	mu         sync.RWMutex
	PeerStore  map[peer.ID]peer.AddrInfo
	handlers   map[string]MessageHandler
	bootstrap  BootstrapConfig
	Ping       *ping.PingService
}

type MessageHandler func(from peer.ID, payload []byte) error

func NewNode(port int, wsPort int, bootstrap BootstrapConfig) (*Node, error) {
	ctx, cancel := context.WithCancel(context.Background())

	priv, _, err := crypto.GenerateKeyPairWithReader(crypto.Ed25519, 0, rand.Reader)
	if err != nil {
		cancel()
		return nil, fmt.Errorf("failed to generate key pair: %w", err)
	}

	var listenAddrs []multiaddr.Multiaddr
	tcpAddr, err := multiaddr.NewMultiaddr(fmt.Sprintf("/ip4/0.0.0.0/tcp/%d", port))
	if err != nil {
		cancel()
		return nil, fmt.Errorf("failed to create TCP multiaddr: %w", err)
	}
	listenAddrs = append(listenAddrs, tcpAddr)

	if wsPort > 0 {
		wsAddr, err := multiaddr.NewMultiaddr(fmt.Sprintf("/ip4/0.0.0.0/tcp/%d/ws", wsPort))
		if err != nil {
			cancel()
			return nil, fmt.Errorf("failed to create WS multiaddr: %w", err)
		}
		listenAddrs = append(listenAddrs, wsAddr)
	}

	cm, err := connmgr.NewConnManager(100, 400, connmgr.WithGracePeriod(time.Minute))
	if err != nil {
		cancel()
		return nil, fmt.Errorf("failed to create connection manager: %w", err)
	}

	opts := []libp2p.Option{
		libp2p.ListenAddrs(listenAddrs...),
		libp2p.Identity(priv),
		libp2p.ConnectionManager(cm),
		libp2p.Ping(true),
		libp2p.Transport(tcp.NewTCPTransport, websocket.New),
		libp2p.NATPortMap(),
		libp2p.EnableNATService(),
		libp2p.EnableHolePunching(),
	}

	if bootstrap.IsSeed {
		opts = append(opts, libp2p.EnableRelayService())
	} else {
		opts = append(opts, libp2p.EnableAutoRelay())
	}

	h, err := libp2p.New(opts...)
	if err != nil {
		cancel()
		return nil, fmt.Errorf("failed to create libp2p host: %w", err)
	}

	kadDHT, err := dht.New(ctx, h,
		dht.Mode(dht.ModeServer),
		dht.BootstrapPeers(DefaultBootstrapPeers...),
	)
	if err != nil {
		cancel()
		return nil, fmt.Errorf("failed to create DHT: %w", err)
	}

	if err := kadDHT.Bootstrap(ctx); err != nil {
		log.Printf("Warning: DHT bootstrap failed: %v", err)
	}

	ps, err := pubsub.NewGossipSub(ctx, h,
		pubsub.WithFloodPublish(true),
		pubsub.WithPeerExchange(true),
	)
	if err != nil {
		cancel()
		return nil, fmt.Errorf("failed to create pubsub: %w", err)
	}

	topic, err := ps.Join(PubSubTopic)
	if err != nil {
		cancel()
		return nil, fmt.Errorf("failed to join pubsub topic: %w", err)
	}

	sub, err := topic.Subscribe()
	if err != nil {
		cancel()
		return nil, fmt.Errorf("failed to subscribe to topic: %w", err)
	}

	pingSvc := ping.NewPingService(h)

	node := &Node{
		Host:      h,
		DHT:       kadDHT,
		PubSub:    ps,
		Topic:     topic,
		Sub:       sub,
		ctx:       ctx,
		cancel:    cancel,
		PeerStore: make(map[peer.ID]peer.AddrInfo),
		handlers:  make(map[string]MessageHandler),
		bootstrap: bootstrap,
		Ping:      pingSvc,
	}

	h.SetStreamHandler(ProtocolID, node.handleStream)
	node.setupDiscovery()
	node.bootstrapPeers()

	return node, nil
}

func (n *Node) bootstrapPeers() {
	peerAddrs := n.bootstrap.Peers
	if len(peerAddrs) == 0 {
		return
	}

	go func() {
		for _, addrStr := range peerAddrs {
			ma, err := multiaddr.NewMultiaddr(addrStr)
			if err != nil {
				log.Printf("Invalid bootstrap peer address %s: %v", addrStr, err)
				continue
			}

			pi, err := peer.AddrInfoFromP2pAddr(ma)
			if err != nil {
				log.Printf("Failed to parse bootstrap peer %s: %v", addrStr, err)
				continue
			}

			for attempt := 0; attempt < 5; attempt++ {
				if err := n.Host.Connect(n.ctx, *pi); err != nil {
					log.Printf("Bootstrap attempt %d to %s failed: %v", attempt+1, pi.ID, err)
					time.Sleep(time.Duration(attempt+1) * 2 * time.Second)
					continue
				}
				log.Printf("Connected to bootstrap peer: %s", pi.ID)

				if err := n.DHT.Bootstrap(n.ctx); err != nil {
					log.Printf("DHT bootstrap after peer connect failed: %v", err)
				}
				break
			}
		}

		ticker := time.NewTicker(n.bootstrap.Period)
		defer ticker.Stop()

		for {
			select {
			case <-n.ctx.Done():
				return
			case <-ticker.C:
				connectedCount := len(n.Host.Network().Peers())
				if connectedCount < 3 {
					log.Printf("Low peer count (%d), re-bootstrapping DHT...", connectedCount)
					if err := n.DHT.Bootstrap(n.ctx); err != nil {
						log.Printf("Periodic DHT bootstrap failed: %v", err)
					}
				}
			}
		}
	}()
}

func (n *Node) setupDiscovery() {
	notifee := &mdnsNotifee{n: n}
	mdnsService := mdns.NewMdnsService(n.Host, MDNSNamespace, notifee)
	if err := mdnsService.Start(); err != nil {
		log.Printf("Failed to start mDNS service: %v", err)
	}

	n.Host.Network().Notify(&networkNotify{n: n})
}

type networkNotify struct {
	n *Node
}

func (nn *networkNotify) Connected(net network.Network, c network.Conn) {
	pi := peer.AddrInfo{
		ID:    c.RemotePeer(),
		Addrs: []multiaddr.Multiaddr{c.RemoteMultiaddr()},
	}
	nn.n.mu.Lock()
	nn.n.PeerStore[c.RemotePeer()] = pi
	nn.n.mu.Unlock()
}

func (nn *networkNotify) Disconnected(net network.Network, c network.Conn) {}

func (nn *networkNotify) Listen(net network.Network, ma multiaddr.Multiaddr) {}

func (nn *networkNotify) ListenClose(net network.Network, ma multiaddr.Multiaddr) {}

type mdnsNotifee struct {
	n *Node
}

func (m *mdnsNotifee) HandlePeerFound(pi peer.AddrInfo) {
	log.Printf("mDNS discovered peer: %s", pi.ID)
	m.n.mu.Lock()
	m.n.PeerStore[pi.ID] = pi
	m.n.mu.Unlock()

	if err := m.n.Host.Connect(m.n.ctx, pi); err != nil {
		log.Printf("Failed to connect to mDNS peer %s: %v", pi.ID, err)
	}
}

func (n *Node) handleStream(s network.Stream) {
	defer s.Close()

	buf := make([]byte, 8192)
	nRead, err := s.Read(buf)
	if err != nil {
		log.Printf("Failed to read from stream: %v", err)
		return
	}

	var msg types.NetworkMessage
	if err := json.Unmarshal(buf[:nRead], &msg); err != nil {
		log.Printf("Failed to unmarshal message: %v", err)
		return
	}

	n.mu.RLock()
	handler, exists := n.handlers[msg.Type]
	n.mu.RUnlock()

	if exists {
		payloadBytes, _ := json.Marshal(msg.Payload)
		if err := handler(s.Conn().RemotePeer(), payloadBytes); err != nil {
			log.Printf("Handler error for type %s: %v", msg.Type, err)
		}
	}
}

func (n *Node) RegisterHandler(msgType string, handler MessageHandler) {
	n.mu.Lock()
	defer n.mu.Unlock()
	n.handlers[msgType] = handler
}

func (n *Node) Broadcast(msgType string, payload interface{}) error {
	msg := types.NetworkMessage{
		Type:      msgType,
		Payload:   payload,
		PeerID:    n.Host.ID().String(),
		Timestamp: time.Now(),
	}

	msgBytes, err := json.Marshal(msg)
	if err != nil {
		return fmt.Errorf("failed to marshal message: %w", err)
	}

	return n.Topic.Publish(n.ctx, msgBytes)
}

func (n *Node) SendToPeer(peerID peer.ID, msgType string, payload interface{}) error {
	msg := types.NetworkMessage{
		Type:      msgType,
		Payload:   payload,
		PeerID:    n.Host.ID().String(),
		Timestamp: time.Now(),
	}

	msgBytes, err := json.Marshal(msg)
	if err != nil {
		return fmt.Errorf("failed to marshal message: %w", err)
	}

	s, err := n.Host.NewStream(n.ctx, peerID, ProtocolID)
	if err != nil {
		return fmt.Errorf("failed to create stream: %w", err)
	}
	defer s.Close()

	_, err = s.Write(msgBytes)
	return err
}

func (n *Node) StartMessageLoop(handler func(msg *pubsub.Message)) {
	go func() {
		for {
			msg, err := n.Sub.Next(n.ctx)
			if err != nil {
				log.Printf("Subscription error: %v", err)
				return
			}
			if msg.ReceivedFrom == n.Host.ID() {
				continue
			}
			handler(msg)
		}
	}()
}

func (n *Node) ConnectToPeer(addrStr string) error {
	addr, err := multiaddr.NewMultiaddr(addrStr)
	if err != nil {
		return fmt.Errorf("invalid multiaddr: %w", err)
	}

	pi, err := peer.AddrInfoFromP2pAddr(addr)
	if err != nil {
		return fmt.Errorf("failed to get peer info: %w", err)
	}

	if err := n.Host.Connect(n.ctx, *pi); err != nil {
		return fmt.Errorf("failed to connect: %w", err)
	}

	return n.DHT.Bootstrap(n.ctx)
}

func (n *Node) AdvertiseInDHT(key string) error {
	_, err := n.DHT.PutValue(n.ctx, "/academia/"+key, []byte(n.Host.ID().String()))
	return err
}

func (n *Node) FindPeerInDHT(peerID peer.ID) (peer.AddrInfo, error) {
	return n.DHT.FindPeer(n.ctx, peerID)
}

func (n *Node) GetPeers() []peer.ID {
	return n.Host.Network().Peers()
}

func (n *Node) Addrs() []multiaddr.Multiaddr {
	return n.Host.Addrs()
}

func (n *Node) ID() peer.ID {
	return n.Host.ID()
}

func (n *Node) FullAddrs() []string {
	var addrs []string
	for _, a := range n.Host.Addrs() {
		addrs = append(addrs, fmt.Sprintf("%s/p2p/%s", a, n.Host.ID()))
	}
	return addrs
}

func (n *Node) Stop() error {
	n.cancel()
	n.Sub.Cancel()
	if err := n.Topic.Close(); err != nil {
		return err
	}
	if err := n.DHT.Close(); err != nil {
		return err
	}
	return n.Host.Close()
}
