# Deployment Plan (`Hybrid PQS PoC`)

Arsitektur deploy hemat biaya (target **~$0/bulan**) tanpa migrasi ke Next.js:

```text
User Browser
  ├──HTTPS──► Cloudflare Pages (apps/web, static SPA)
  │             └──POST /api/*──► Azure Container Apps (apps/oracle, Alpine 58.6 MB)
  │                                  ├── scale-to-zero (0.25 vCPU, 0.5 GiB, min=0, max=1)
  │                                  └── sendTransaction (gas dibayar Oracle)
  └──MetaMask (Sepolia testnet)──────────────► Transactions.sol (Sepolia, chainId 11155111)
```

---

## 1. Prasyarat & Data Sepolia

Siapkan wallet khusus testnet (jangan pakai wallet pribadi/mainnet):

- **`ETHEREUM_URL`**: URL RPC Sepolia (Alchemy / Infura free tier).
- **`ORACLE_PRIVATE_KEY`**: private key wallet Oracle (wajib prefix `0x`, isi sedikit Sepolia ETH untuk gas relay).
- **`DEPLOYER_KEY`**: boleh sama dengan wallet Oracle untuk hemat faucet.
- **`ETHERSCAN_API_KEY`**: opsional, untuk verify kontrak di Sepolia Etherscan.

---

## 2. Deploy Smart Contract (`apps/ethereum`)

```bash
cd apps/ethereum

ORACLE_ADDRESS=0xALAMAT_ORACLE_KAMU \
forge script script/Deploy.s.sol:Deploy \
  --rpc-url "https://URL_RPC_SEPOLIA_KAMU" \
  --private-key "0xPRIVATE_KEY_DEPLOYER" \
  --broadcast \
  --verify \
  --etherscan-api-key "API_KEY_ETHERSCAN_KAMU"
```

Catat alamat output `Transactions deployed at: 0xCONTRACT_ADDRESS`.  
*(Jika `Transactions.sol` berubah, jalankan `just compile-contract` dulu agar Go artifact ikut terbarui.)*

---

## 3. Deploy Oracle ke Azure Container Apps (`apps/oracle`)

Workflow: `.github/workflows/deploy-oracle.yml`  
Image runtime: `alpine:3` + `liboqs 0.17.0` minimal (`SIG_ml_dsa;SIG_falcon;SIG_mayo;SIG_snova`) = **58.6 MB**.

### 3.1 Buat Service Principal (Azure Cloud Shell)

1. Buka [portal.azure.com](https://portal.azure.com) → ikon terminal **`>_` (Cloud Shell)** → **Bash**.
2. Ambil subscription ID:
   ```bash
   az account show --query id -o tsv
   ```
3. Buat Service Principal (ganti `<SUBSCRIPTION_ID>`):
   ```bash
   az ad sp create-for-rbac \
     --name "hybrid-pqc-oracle-deployer" \
     --role contributor \
     --scopes /subscriptions/<SUBSCRIPTION_ID> \
     --sdk-auth
   ```
4. Salin seluruh output JSON-nya.

### 3.2 Tambahkan GitHub Secrets (Oracle)

Di GitHub: **Settings → Secrets and variables → Actions → New repository secret**:

| Secret | Nilai |
| --- | --- |
| `AZURE_CREDENTIALS` | JSON output dari langkah 3.1 |
| `ETHEREUM_URL` | URL RPC Sepolia |
| `ORACLE_PRIVATE_KEY` | `0x...` private key wallet Oracle |
| `CONTRACT_ADDRESS` | Alamat kontrak dari Langkah 2 |
| `ALLOWED_ORIGINS` | URL HTTPS Cloudflare Pages (mis. `https://hybrid-pqc-poc.pages.dev`) |

*(Opsional di tab **Variables**: `AZURE_RESOURCE_GROUP`, `AZURE_LOCATION`, `AZURE_ACA_ENV`, `AZURE_CONTAINER_APP`, `SIGN_RATE_LIMIT_MAX`.)*

### 3.3 Jalankan Workflow Oracle

1. Buka tab **Actions → Deploy Oracle to Azure Container Apps → Run workflow**.
2. Jika repo **private**: setelah job `build-and-push` selesai, buka **Packages → `...-oracle` → Package settings → Change visibility → Public** (agar Azure bisa pull dari GHCR tanpa ACR berbayar), lalu re-run job `deploy-azure`.
3. Salin URL HTTPS di akhir log `deploy-azure`:
   ```text
   https://hybrid-pqc-oracle.<hash>.southeastasia.azurecontainerapps.io
   ```
4. Verifikasi:
   ```bash
   curl https://<URL_ORACLE>/health
   ```

### 3.4 Pengaman Kredit Azure for Students

- Kuota gratis Consumption plan: **180.000 vCPU-s**, **360.000 GiB-s**, **2.000.000 requests/bulan**.
- Setting `0.25 vCPU`, `0.5 GiB`, `min-replicas 0`, `max-replicas 1` = **200 jam aktif/bulan** gratis (idle = Rp 0).
- `max-replicas 1` wajib dipertahankan selama `senderLocks` dan rate limiter disimpan in-memory.
- Jangan pakai Azure Container Registry (ACR) berbayar — gunakan **GHCR** (`ghcr.io`).
- Pasang **Budget Alert** di Azure Cost Management (`$1`, `$5`, `$10`).

---

## 4. Deploy Web Client ke Cloudflare Pages (`apps/web`)

Workflow: `.github/workflows/deploy-web.yml`  
Konfigurasi: `apps/web/wrangler.jsonc`, `apps/web/public/_redirects`, `apps/web/public/_headers`.

### 4.1 Tambahkan GitHub Secrets (Web)

| Secret | Nilai |
| --- | --- |
| `CLOUDFLARE_API_TOKEN` | API Token dengan izin *Cloudflare Pages: Edit* |
| `CLOUDFLARE_ACCOUNT_ID` | Account ID Cloudflare |
| `VITE_ORACLE_URL` | `https://...azurecontainerapps.io` dari Langkah 3.3 |
| `VITE_CONTRACT_ADDRESS` | Alamat kontrak Sepolia dari Langkah 2 |
| `VITE_SEPOLIA_RPC_URL` | Opsional, disarankan RPC Alchemy/Infura |

*(Opsional di tab **Variables**: `CF_PAGES_PROJECT`, default `hybrid-pqc-poc`.)*

### 4.2 Jalankan Deploy Web

- Otomatis via push ke `main` (perubahan di `apps/web/**`) atau manual lewat **Actions → Deploy Web to Cloudflare Pages → Run workflow**.
- Deploy manual dari lokal (opsional):
  ```bash
  cd apps/web
  pnpm pages:deploy
  ```

---

## 5. Mitigasi Keamanan PoC yang Sudah Aktif

- **Mainnet diblokir** di backend (`CHAIN_ID` hanya `31337` / `11155111` + verifikasi RPC) dan di frontend.
- **HTTPS wajib** (`REQUIRE_HTTPS=true` di Azure; `ALLOWED_ORIGINS` tidak boleh `*`).
- **Rate limit**: umum `/api` = `10 req/s` per IP; `/api/sign` = `5 req/menit` per IP (`SIGN_RATE_LIMIT_MAX`).
- **Monitor saldo Oracle**: warning startup jika saldo `< 0.05 ETH`.
- **Dedicated burner key di browser**: input private key wallet pribadi dihapus & ditolak; user hanya mentransfer sedikit ETH testnet ke burner melalui MetaMask (`Fund Burner`), lalu `Deposit`/`Withdraw` ditandatangani lokal oleh burner di browser.

---

## 6. Versi Komponen Utama

| Komponen | Versi |
| --- | --- |
| Solidity | `0.8.38` |
| Go / Docker | `1.27.0` (`golang:1.27-alpine` → `alpine:3`) |
| `go-ethereum` | `v1.17.12` |
| `gofiber/fiber/v2` | `v2.52.16` |
| `liboqs` / `liboqs-go` | `v0.17.0` (`OQS_MINIMAL_BUILD`: ML-DSA, Falcon, MAYO, SNOVA) |
| Node / Web Docker | `node:26-alpine` → `nginx:alpine` |
| `pnpm` / `wrangler` | `12.31.0` / `4.177.0` |
| React / Vite / Vitest | `19.3.1` / `8.4.6` / `5.1.2` |

*(Catatan: `liboqs v0.17.0` memperbarui MAYO & SNOVA ke spesifikasi NIST Round 3 — identifier SNOVA berganti dari `SNOVA_24_5_4/37_8_4/60_10_4` menjadi `SNOVA_I_K/SNOVA_III_K/SNOVA_V_K`, dan key lama dari `v0.12.0` tidak kompatibel.)*

---

## 7. Perintah Verifikasi Lokal

```bash
# 1. Foundry (unit, conformance, fuzz, invariant)
docker run --rm -v "$(pwd)/apps/ethereum:/work" -w /work \
  --entrypoint forge ghcr.io/foundry-rs/foundry:latest test -v

# 2. Oracle Alpine image + Go tests
docker build --target builder -t hybrid-pqc-oracle:builder apps/oracle
docker build -t hybrid-pqc-oracle:alpine apps/oracle

# 3. Web client build + Alpine image
cd apps/web && pnpm build
docker build -t hybrid-pqc-web:alpine apps/web

# 4. Lean 4 formal verification (butuh elan/lake)
cd formal && lake build
```
