from __future__ import annotations

import sys


def main(argv: list[str]) -> int:
    if len(argv) == 1 and argv[0] == "--version":
        print("py-demo 1.0.0")
        return 0
    if len(argv) == 2 and argv[0] == "greet":
        print(f"Hello, {argv[1]}!")
        return 0
    # Deliberate spec bug: writes to stderr on unknown flags but exits 0.
    print(f"unknown arguments: {' '.join(argv)}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
