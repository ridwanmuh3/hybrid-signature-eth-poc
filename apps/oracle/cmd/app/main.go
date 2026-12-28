package main

import (
	"context"
	"log"
	"math/big"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/ethereum/go-ethereum/common"
	"github.com/gofiber/fiber/v2"
	"github.com/gofiber/fiber/v2/middleware/cors"
	"github.com/gofiber/fiber/v2/middleware/logger"
	"github.com/gofiber/fiber/v2/middleware/recover"

	transactions "github.com/ridwanmuh3/hybrid-pqc-poc/apps/oracle/artifacts"
	"github.com/ridwanmuh3/hybrid-pqc-poc/apps/oracle/internal/config"
	"github.com/ridwanmuh3/hybrid-pqc-poc/apps/oracle/internal/route"
	"github.com/ridwanmuh3/hybrid-pqc-poc/apps/oracle/internal/util"
)

// allowedChainIDs restricts the PoC oracle to local Anvil (31337) and Sepolia (11155111).
// Mainnet is explicitly blocked because /api/sign accepts raw user private keys.
var allowedChainIDs = map[int64]string{
	31337:    "Anvil/Local",
	11155111: "Sepolia",
}

// minOracleBalanceWei warns at startup when oracle gas balance drops below 0.05 ETH.
var minOracleBalanceWei = big.NewInt(50_000_000_000_000_000)

func main() {
	viperConfig := config.NewViper()
	app := config.NewFiber()

	configuredChainID := viperConfig.GetInt64("CHAIN_ID")
	networkName, ok := allowedChainIDs[configuredChainID]
	if !ok {
		log.Fatalf("refusing to start on unsupported CHAIN_ID=%d (allowed: 31337 Anvil, 11155111 Sepolia; mainnet is blocked for this PoC)", configuredChainID)
	}

	client := config.NewGethClient(viperConfig)
	startupCtx, startupCancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer startupCancel()

	rpcChainID, err := client.ChainID(startupCtx)
	if err != nil {
		log.Fatalf("failed to fetch RPC chain ID: %v", err)
	}
	if rpcChainID.Int64() != configuredChainID {
		log.Fatalf("RPC chain ID mismatch: RPC returned %d but CHAIN_ID=%d", rpcChainID.Int64(), configuredChainID)
	}
	log.Printf("Connected to %s (chain_id=%d)", networkName, configuredChainID)

	contractAddrHex := viperConfig.GetString("CONTRACT_ADDRESS")
	if !common.IsHexAddress(contractAddrHex) {
		log.Fatalf("invalid or missing CONTRACT_ADDRESS: %q", contractAddrHex)
	}
	contractAddress := common.HexToAddress(contractAddrHex)

	contractInstance, err := transactions.NewTransactions(contractAddress, client)
	if err != nil {
		log.Fatalf("failed to connect access smart contract: %v", err)
	}

	auth, _, err := util.SetupOracleAuth(viperConfig)
	if err != nil {
		log.Fatalf("failed to setup oracle auth: %v", err)
	}
	if err := util.ValidateOracleAuth(contractInstance, auth); err != nil {
		log.Fatalf("failed oracle auth validation: %v", err)
	}

	if bal, err := client.BalanceAt(startupCtx, auth.From, nil); err != nil {
		log.Printf("WARNING: failed to check oracle balance: %v", err)
	} else if bal.Cmp(minOracleBalanceWei) < 0 {
		log.Printf("WARNING: low oracle gas balance for %s: %s wei (< 0.05 ETH)", auth.From.Hex(), bal.String())
	} else {
		log.Printf("Oracle %s balance: %s wei", auth.From.Hex(), bal.String())
	}

	requireHTTPS := viperConfig.GetBool("REQUIRE_HTTPS")
	allowedOrigins := viperConfig.GetString("ALLOWED_ORIGINS")
	if requireHTTPS && (allowedOrigins == "" || allowedOrigins == "*") {
		log.Fatalf("ALLOWED_ORIGINS must be explicitly set (not '*') when REQUIRE_HTTPS=true")
	}
	if allowedOrigins == "" {
		allowedOrigins = "*"
	}

	// middleware
	app.Use(recover.New())
	if requireHTTPS {
		app.Use(func(c *fiber.Ctx) error {
			if c.Path() == "/health" {
				return c.Next()
			}
			if c.Protocol() != "https" && c.Get("X-Forwarded-Proto") != "https" {
				return c.Status(fiber.StatusForbidden).JSON(fiber.Map{
					"status":  "error",
					"message": "HTTPS is required for this PoC oracle",
				})
			}
			return c.Next()
		})
	}
	app.Use(cors.New(cors.Config{
		AllowOrigins: allowedOrigins,
		AllowHeaders: "Origin, Content-Type, Accept",
		AllowMethods: "GET, POST, OPTIONS",
	}))
	app.Use(logger.New())

	route.Setup(app, viperConfig, client, contractInstance)

	// Graceful shutdown on SIGINT / SIGTERM
	quit := make(chan os.Signal, 1)
	signal.Notify(quit, syscall.SIGINT, syscall.SIGTERM)

	go func() {
		<-quit
		log.Println("Shutting down oracle server...")
		if err := app.Shutdown(); err != nil {
			log.Printf("server shutdown error: %v", err)
		}
	}()

	port := viperConfig.GetString("PORT")
	if port == "" {
		port = "9000"
	}
	log.Printf("Oracle server listening on :%s", port)
	if err = app.Listen(":" + port); err != nil {
		log.Fatalf("failed to start server: %v", err)
	}
}
