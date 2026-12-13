#!/bin/bash
set -euo pipefail

root=$(cd "$(dirname "$0")" && pwd)
cd "$root"
port=""
check=false
open_panel=true
while [ "$#" -gt 0 ]; do
    case "$1" in
        --check) check=true ;;
        --no-open) open_panel=false ;;
        --port=*) port=$(echo "$1" | cut -d= -f2-) ;;
        *) echo "Usage: ./start-macos.sh [--check] [--no-open] [--port=4373]" >&2; exit 2 ;;
    esac
    shift
done
case "$(uname -m)" in
    arm64) architecture=arm64 ;;
    x86_64) architecture=x64 ;;
    *) echo 'Unsupported macOS architecture.' >&2; exit 1 ;;
esac
manifest="$root/vendor/node/manifest.json"
node="$root/vendor/node/darwin-$architecture/node"
expected=$(/usr/bin/plutil -extract "targets.darwin-$architecture.sha256" raw -o - "$manifest")
actual=$(shasum -a 256 "$node" | awk '{print $1}')
if [ "$actual" != "$expected" ]; then
    echo 'The bundled Node.js file does not match the package checksum.' >&2
    exit 1
fi
chmod u+x "$node"
version=$(/usr/bin/plutil -extract version raw -o - "$manifest")
if [ "$("$node" --version)" != "v$version" ]; then
    echo 'The bundled Node.js executable cannot run on this system.' >&2
    exit 1
fi

find_ego() {
    local candidate reported
    for candidate in "${EGO_BROWSER_BIN:-}" "$(command -v ego-browser || true)" "$HOME/.local/bin/ego-browser"; do
        if [ -n "$candidate" ] && [ -x "$candidate" ] &&
            reported=$("$candidate" --version 2>&1) && [[ "$reported" =~ ego-browser[[:space:]][0-9] ]]; then
            printf '%s\n' "$candidate"
            return 0
        fi
    done
    return 1
}

ego=$(find_ego || true)
if [ "$check" = true ]; then
    ego_status=missing
    if [ -n "$ego" ]; then ego_status=available; fi
    printf 'Node.js %s, %s, Ego CLI %s\n' "$version" "$architecture" "$ego_status"
    exit 0
fi
if [ -z "$ego" ]; then
    config="$root/bootstrap/ego.json"
    app="$HOME/Applications/ego lite.app"
    if [ -d "/Applications/ego lite.app" ]; then
        app="/Applications/ego lite.app"
    elif [ ! -d "$app" ]; then
        download=$(/usr/bin/plutil -extract "darwin.$architecture" raw -o - "$config")
        expected_team=$(/usr/bin/plutil -extract darwinTeam raw -o - "$config")
        temporary=$(mktemp -d "${TMPDIR:-/tmp}/credit-ego.XXXXXX")
        mount="$temporary/mounted"
        mkdir "$mount"
        cleanup() {
            /usr/bin/hdiutil detach "$mount" -quiet >/dev/null 2>&1 || true
            rm -f "$temporary/ego.dmg"
            rmdir "$mount" "$temporary" 2>/dev/null || true
        }
        trap cleanup EXIT
        curl --proto '=https' --fail --location --retry 1 --max-time 240 "$download" -o "$temporary/ego.dmg"
        /usr/bin/hdiutil attach -readonly -nobrowse -quiet -mountpoint "$mount" "$temporary/ego.dmg"
        source_app="$mount/ego lite.app"
        /usr/bin/codesign --verify --deep --strict "$source_app"
        team=$(/usr/bin/codesign -dv --verbose=4 "$source_app" 2>&1 | awk -F= '/^TeamIdentifier=/{print $2}')
        if [ "$team" != "$expected_team" ]; then
            echo 'Unable to verify the official Ego Lite macOS publisher.' >&2
            exit 1
        fi
        mkdir -p "$HOME/Applications"
        /usr/bin/ditto "$source_app" "$app"
        cleanup
        trap - EXIT
    fi
    /usr/bin/open -a "$app"
    for attempt in $(seq 1 20); do
        ego=$(find_ego || true)
        if [ -n "$ego" ]; then break; fi
        sleep 1
    done
fi
if [ -z "$ego" ]; then
    echo 'Finish first-run setup in Ego Lite, then run this launcher again.' >&2
    exit 1
fi
export EGO_BROWSER_BIN="$ego"
export CREDIT_DATA_DIR="${CREDIT_DATA_DIR:-$HOME/Library/Application Support/AI Credit Collector}"
address=$("$node" "$root/bootstrap/launch.mjs" "$port")
if [ "$open_panel" = true ]; then /usr/bin/open "$address"; fi
printf '%s\n' "$address"

