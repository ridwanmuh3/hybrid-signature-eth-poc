package config

import (
	"log"
	"os"

	"github.com/spf13/viper"
)

func NewViper() *viper.Viper {
	config := viper.New()
	config.AutomaticEnv()

	if _, err := os.Stat("./.env"); err == nil {
		config.SetConfigName(".env")
		config.SetConfigType("env")
		config.AddConfigPath("./")
		if err := config.ReadInConfig(); err != nil {
			log.Fatalf("failed to read env: %v", err)
		}
	} else {
		log.Println("no ./.env file found; reading configuration from environment variables")
	}

	return config
}
