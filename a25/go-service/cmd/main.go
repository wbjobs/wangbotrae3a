package main

import (
	"fmt"
	"log"
	"net"
	"net/http"

	"github.com/bim-platform/go-service/internal/server"
	"github.com/bim-platform/go-service/internal/quic"
	"github.com/bim-platform/go-service/internal/scenegraph"
	"github.com/improbable-eng/grpc-web/go/grpcweb"
	"google.golang.org/grpc"
)

func main() {
	bimServer := server.NewBIMServer()
	defaultScene := bimServer.CreateScene("default-scene", "City BIM Project")

	scenes := make(map[string]*scenegraph.SceneGraph)
	scenes["default-scene"] = defaultScene

	quicServer := quic.NewQUICServer(":4242", scenes)
	if err := quicServer.Start(); err != nil {
		log.Printf("Warning: Failed to start QUIC server: %v", err)
	} else {
		fmt.Printf("QUIC server listening on :4242 (UDP)\n")
	}

	grpcServer := grpc.NewServer()

	wrappedServer := grpcweb.WrapServer(grpcServer,
		grpcweb.WithOriginFunc(func(origin string) bool {
			return true
		}),
		grpcweb.WithWebsockets(true),
		grpcweb.WithWebsocketOriginFunc(func(req *http.Request) bool {
			return true
		}),
	)

	mux := http.NewServeMux()
	mux.Handle("/", wrappedServer)
	mux.HandleFunc("/health", func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
		w.Write([]byte("OK"))
	})

	httpServer := &http.Server{
		Addr:    ":8080",
		Handler: mux,
	}

	go func() {
		lis, err := net.Listen("tcp", ":50051")
		if err != nil {
			log.Fatalf("Failed to listen: %v", err)
		}
		fmt.Printf("gRPC server listening on :50051 (TCP)\n")
		if err := grpcServer.Serve(lis); err != nil {
			log.Fatalf("Failed to serve gRPC: %v", err)
		}
	}()

	fmt.Printf("gRPC-Web server listening on :8080 (TCP/HTTP2)\n")
	fmt.Println("Dual-stack transport: TCP (gRPC-Web) + QUIC (UDP fallback)")
	if err := httpServer.ListenAndServe(); err != nil {
		log.Fatalf("Failed to serve HTTP: %v", err)
	}
}
