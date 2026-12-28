package route

import (
	"runtime"
	"time"

	"github.com/ethereum/go-ethereum/common"
	"github.com/ethereum/go-ethereum/ethclient"
	"github.com/gofiber/fiber/v2"
	"github.com/gofiber/fiber/v2/middleware/limiter"
	"github.com/spf13/viper"

	transactions "github.com/ridwanmuh3/hybrid-pqc-poc/apps/oracle/artifacts"
	"github.com/ridwanmuh3/hybrid-pqc-poc/apps/oracle/internal/handler"
)

func Setup(app *fiber.App, viperConfig *viper.Viper, client *ethclient.Client, contractInstance *transactions.Transactions) {
	// Health check
	app.Get("/health", func(c *fiber.Ctx) error {
		return c.JSON(fiber.Map{
			"status":  "ok",
			"service": "hybrid-pqc-oracle",
			"go":      runtime.Version(),
			"time":    time.Now().UTC().Format(time.RFC3339),
		})
	})

	// General API rate limit: 10 requests per second per IP.
	api := app.Group("/api", limiter.New(limiter.Config{
		Max:        10,
		Expiration: 1 * time.Second,
	}))

	// Stricter limit on /api/sign because the oracle pays Sepolia gas for each tx.
	signMax := viperConfig.GetInt("SIGN_RATE_LIMIT_MAX")
	if signMax <= 0 {
		signMax = 5
	}
	signLimiter := limiter.New(limiter.Config{
		Max:        signMax,
		Expiration: 1 * time.Minute,
	})

	api.Post("/generate-key", handler.GenerateKeypairHandler)
	api.Post("/sign", signLimiter, handler.SendAndSignTransactionHandler(viperConfig, client, contractInstance))
	api.Get("/transactions/:txhash", handler.GetTransactionByHashHandler(client))
	contractAddress := common.HexToAddress(viperConfig.GetString("CONTRACT_ADDRESS"))
	api.Post("/verify", handler.VerifyTransactionByHashHandler(client, contractAddress))
}
