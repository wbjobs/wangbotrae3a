package server

import (
	"context"
	"io"
	"sync"
	"time"

	"github.com/bim-platform/go-service/internal/crdt"
	"github.com/bim-platform/go-service/internal/scenegraph"
	"github.com/google/uuid"
)

type Session struct {
	ID        string
	SceneID   string
	Users     map[string]*UserSession
	Scene     *scenegraph.SceneGraph
	mu        sync.RWMutex
	broadcast chan *SceneChangeEvent
}

type UserSession struct {
	UserID    string
	UserName  string
	JoinedAt  time.Time
	Stream    chan *SyncResponse
	Active    bool
}

type SceneChangeEvent struct {
	SceneID    string
	Version    int64
	Operations []*crdt.Operation
	Timestamp  int64
}

type BIMServer struct {
	sessions map[string]*Session
	scenes   map[string]*scenegraph.SceneGraph
	mu       sync.RWMutex
}

func NewBIMServer() *BIMServer {
	return &BIMServer{
		sessions: make(map[string]*Session),
		scenes:   make(map[string]*scenegraph.SceneGraph),
	}
}

func (s *BIMServer) CreateScene(sceneID, name string) *scenegraph.SceneGraph {
	s.mu.Lock()
	defer s.mu.Unlock()

	scene := scenegraph.NewSceneGraph(sceneID, name)
	s.scenes[sceneID] = scene
	return scene
}

func (s *BIMServer) GetScene(sceneID string) (*scenegraph.SceneGraph, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	scene, exists := s.scenes[sceneID]
	return scene, exists
}

func (s *BIMServer) JoinSession(ctx context.Context, sceneID, userID, userName string) (*Session, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	session, exists := s.sessions[sceneID]
	if !exists {
		scene, sceneExists := s.scenes[sceneID]
		if !sceneExists {
			scene = scenegraph.NewSceneGraph(sceneID, "Default Scene")
			s.scenes[sceneID] = scene
		}
		session = &Session{
			ID:        uuid.New().String(),
			SceneID:   sceneID,
			Users:     make(map[string]*UserSession),
			Scene:     scene,
			broadcast: make(chan *SceneChangeEvent, 100),
		}
		s.sessions[sceneID] = session
		go session.runBroadcast()
	}

	session.mu.Lock()
	defer session.mu.Unlock()

	userSession := &UserSession{
		UserID:   userID,
		UserName: userName,
		JoinedAt: time.Now(),
		Stream:   make(chan *SyncResponse, 50),
		Active:   true,
	}
	session.Users[userID] = userSession

	return session, nil
}

func (s *BIMServer) LeaveSession(sceneID, userID string) {
	s.mu.RLock()
	session, exists := s.sessions[sceneID]
	s.mu.RUnlock()

	if !exists {
		return
	}

	session.mu.Lock()
	defer session.mu.Unlock()

	if user, ok := session.Users[userID]; ok {
		user.Active = false
		close(user.Stream)
		delete(session.Users, userID)
	}
}

func (s *BIMServer) SyncOperations(ctx context.Context, sceneID string, userID string, opStream <-chan *crdt.Operation, respStream chan<- *SyncResponse) error {
	s.mu.RLock()
	session, exists := s.sessions[sceneID]
	s.mu.RUnlock()

	if !exists {
		return io.EOF
	}

	session.mu.RLock()
	userSession, userExists := session.Users[userID]
	session.mu.RUnlock()

	if !userExists {
		return io.EOF
	}

	go func() {
		for {
			select {
			case <-ctx.Done():
				return
			case resp, ok := <-userSession.Stream:
				if !ok {
					return
				}
				select {
				case respStream <- resp:
				case <-ctx.Done():
					return
				}
			}
		}
	}()

	for {
		select {
		case <-ctx.Done():
			return nil
		case op, ok := <-opStream:
			if !ok {
				return nil
			}
			if err := session.Scene.ApplyOperation(op); err != nil {
				resp := &SyncResponse{
					OperationID: op.ID,
					Applied:     false,
				}
				select {
				case userSession.Stream <- resp:
				default:
				}
				continue
			}

			event := &SceneChangeEvent{
				SceneID:    sceneID,
				Version:    session.Scene.Version,
				Operations: []*crdt.Operation{op},
				Timestamp:  time.Now().UnixNano(),
			}
			select {
			case session.broadcast <- event:
			default:
			}

			resp := &SyncResponse{
				OperationID:   op.ID,
				Applied:       true,
				AppliedVersion: session.Scene.Version,
			}
			select {
			case userSession.Stream <- resp:
			default:
			}
		}
	}
}

func (s *Session) runBroadcast() {
	for event := range s.broadcast {
		s.mu.RLock()
		for _, user := range s.Users {
			if user.Active {
				select {
				case user.Stream <- &SyncResponse{
					Applied:       true,
					AppliedVersion: event.Version,
				}:
				default:
				}
			}
		}
		s.mu.RUnlock()
	}
}

func (s *BIMServer) GetOnlineUsers(sceneID string) []*UserSession {
	s.mu.RLock()
	session, exists := s.sessions[sceneID]
	s.mu.RUnlock()

	if !exists {
		return nil
	}

	session.mu.RLock()
	defer session.mu.RUnlock()

	users := make([]*UserSession, 0, len(session.Users))
	for _, user := range session.Users {
		users = append(users, user)
	}
	return users
}

type SyncResponse struct {
	OperationID    string
	Applied        bool
	AppliedVersion int64
	Conflicts      []string
}
