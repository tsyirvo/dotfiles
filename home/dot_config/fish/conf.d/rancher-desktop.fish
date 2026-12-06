# Sorts after vendor mise-activate.fish: mise activate moves PATH entries added before it behind
# /usr/local/bin, where OrbStack's kubectl would win.
fish_add_path --global --move --path "$HOME/.rd/bin"
