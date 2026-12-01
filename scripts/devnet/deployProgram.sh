#!/usr/bin/env bash
# Builds a program for devnet, writes its program and IDL buffers, hands both to
# the devnet multisig's vault, and creates the multisig transaction and proposal
# that upgrade the program from them.
#
# Usage: scripts/devnet/deployProgram.sh <program>
#   <program>: conditional_vault, price_based_performance_package, futarchy,
#   launchpad_v7, launchpad_v8, bid_wall or mint_governor
#
# RPC defaults to the public devnet endpoint and PAYER to the default keypair.
# PAYER pays for the buffers and must be a member of the multisig. If a step
# fails, run the script again: it continues with the same program buffer.

set -euo pipefail

case "${1:-}" in
  conditional_vault) PROGRAM_ID=VLTX1ishMBbcX3rdBWGssxawAo1Q2X2qxYFYqiGodVg DIR=conditional_vault FEATURES=production ;;
  price_based_performance_package) PROGRAM_ID=pbPPQH7jyKoSLu8QYs3rSY3YkDRXEBojKbTgnUg7NDS DIR=price_based_performance_package FEATURES=production,devnet ;;
  futarchy) PROGRAM_ID=FUTARELBfJfQ8RDGhg1wdhddq1odMAJUePHFuBYfUxKq DIR=futarchy FEATURES=production,devnet ;;
  launchpad_v7) PROGRAM_ID=moontUzsdepotRGe5xsfip7vLPTJnVuafqdUWexVnPM DIR=v07_launchpad FEATURES=production,devnet ;;
  launchpad_v8) PROGRAM_ID=moonDJUoHteKkGATejA5bdJVwJ6V6Dg74gyqyJTx73n DIR=v08_launchpad FEATURES=production,devnet ;;
  bid_wall) PROGRAM_ID=WALL8ucBuUyL46QYxwYJjidaFYhdvxUFrgvBxPshERx DIR=bid_wall FEATURES=production,devnet ;;
  mint_governor) PROGRAM_ID=gvnr27cVeyW3AVf3acL7VCJ5WjGAphytnsgcK1feHyH DIR=mint_governor FEATURES=production ;;
  *)
    echo "Usage: $0 conditional_vault|price_based_performance_package|futarchy|launchpad_v7|launchpad_v8|bid_wall|mint_governor" >&2
    exit 1
    ;;
esac
LIB=$1

VAULT=49jW7UkPtmNGee9Ck8jUvP5z7ugYBeRbz9L3GV6YTNXG
RPC=${RPC:-https://api.devnet.solana.com}
PAYER=${PAYER:-$HOME/.config/solana/id.json}

# Use Agave 4.3.0 and Anchor 0.32.2, whatever versions are installed globally.
export PATH="$HOME/.local/share/solana/install/releases/4.3.0/solana-release/bin:$PATH"
anchor032() { "$HOME/.avm/bin/anchor-0.32.2" "$@"; }

cd "$(dirname "$0")/../.."
OUT=target/devnet

# The cargo-build-sbf bundled with Agave 4.3.0 needs --arch v3 to emit SBPFv3.
cargo-build-sbf --manifest-path "programs/$DIR/Cargo.toml" --sbf-out-dir "$PWD/$OUT" --arch v3 --features "$FEATURES"
anchor032 idl build -p "$LIB" -o "$OUT/$LIB.json" -- --features "$FEATURES"

# One buffer keypair per build, so a re-run continues the same buffer and a changed build gets a new one.
BUFFER_KEYPAIR=$OUT/$LIB-buffer-$(shasum -a 256 "$OUT/$LIB.so" | cut -c1-16).json
[ -f "$BUFFER_KEYPAIR" ] || solana-keygen new --no-bip39-passphrase --silent -o "$BUFFER_KEYPAIR"
BUFFER=$(solana-keygen pubkey "$BUFFER_KEYPAIR")

# The vault only receives a buffer after a complete write.
BUFFER_AUTHORITY=$(solana program show "$BUFFER" -u "$RPC" --output json-compact 2>/dev/null | jq -r .authority || true)
if [ "$BUFFER_AUTHORITY" = "$VAULT" ]; then
  echo "Program buffer $BUFFER is already written and belongs to the vault."
else
  solana program write-buffer "$OUT/$LIB.so" --buffer "$BUFFER_KEYPAIR" -u "$RPC" -k "$PAYER"
  solana program set-buffer-authority "$BUFFER" --new-buffer-authority "$VAULT" -u "$RPC" -k "$PAYER"
fi

IDL_BUFFER=$(anchor032 idl write-buffer "$PROGRAM_ID" -f "$OUT/$LIB.json" --provider.cluster "$RPC" --provider.wallet "$PAYER" | tee /dev/stderr | awk '/Idl buffer created:/ {print $4}')
anchor032 idl set-authority "${IDL_BUFFER:?Anchor printed no IDL buffer address}" -p "$PROGRAM_ID" -n "$VAULT" --provider.cluster "$RPC" --provider.wallet "$PAYER"

ANCHOR_PROVIDER_URL="$RPC" ANCHOR_WALLET="$PAYER" yarn -s tsx scripts/devnet/proposeProgramUpgrade.ts devnet "$PROGRAM_ID" "$BUFFER" "$IDL_BUFFER"
