# portkill

Free the port that is in use.

## What it solves

You start your dev server and get:

```
Error: listen EADDRINUSE: address already in use :::3000
```

Something from yesterday's run is still holding port 3000, and now you are
hunting a PID through Task Manager or raw `netstat` output. `portkill` finds
the process listening on a port, shows you what it is, and kills it - on
Windows, macOS and Linux, with no dependencies.

## Before / after

Before - the port is stuck and the error says nothing useful:

```
$ npm run dev
Error: listen EADDRINUSE: address already in use :::3000
```

After - one command finds the owner and frees it:

```
$ portkill 3000 --force
Port 3000 is in use by 1 listener:
  PID 14404  node.exe  tcp  0.0.0.0:3000
    command: node server.js
Killed PID 14404.
Port 3000 is now free.
```

Not sure what is holding a port? Ask first, kill later:

```
$ portkill 3000 --dry-run
```

Or see everything that is listening at once:

```
$ portkill --list
Listening ports (3 sockets):
PORT  PROTO  ADDRESS          PID    PROCESS
3000  tcp    0.0.0.0:3000     14404  node.exe
5432  tcp    127.0.0.1:5432   812    postgres.exe
5353  udp    0.0.0.0:5353     777    mdnsd
```

## When to use it

- `EADDRINUSE` / "address already in use" when starting a dev server.
- A `docker compose up` or test run complains a port is taken.
- You want to know what is listening on a port before you touch it
  (`--dry-run`, `--list`).
- A stuck process ignores a polite kill and you need `SIGKILL`.
- You are writing a script that needs a machine-readable report (`--json`).

## Install

```sh
npm install -g portkill
# or run it straight from the repo
node src/cli.ts 3000
```

Requires Node 24 or newer.

## Usage

```
portkill <port> [--json] [--dry-run | --force] [--signal SIGTERM|SIGKILL]
portkill --list [--json]
portkill completions <shell>
```

| Option | Meaning |
| --- | --- |
| `--list` | List every listening port with its process. No `<port>` needed. |
| `--signal <sig>` | Signal to send first: `SIGTERM` (default, graceful) or `SIGKILL`. `TERM`/`KILL` and `15`/`9` also work. |
| `--dry-run` | Only report what is listening. Never kills. |
| `--force`, `-f` | Kill listeners without asking for confirmation. |
| `--json` | Print a machine-readable report. |
| `--help`, `-h` | Show help. |

`--signal SIGKILL` skips the graceful step and kills immediately (on Windows
that means `taskkill /F`). Without it, portkill sends `SIGTERM` first and only
escalates to `SIGKILL` with `--force`.

### Shell completions

`portkill completions <shell>` prints a completion script for `bash`, `zsh`,
`fish` or `powershell` (`pwsh` works as an alias):

```sh
portkill completions bash       > /etc/bash_completion.d/portkill
portkill completions zsh        > "${fpath[1]}/_portkill"
portkill completions fish       > ~/.config/fish/completions/portkill.fish
portkill completions powershell # paste into your $PROFILE
```

Without `--force`, portkill asks before killing when run in a terminal. In a
script or pipe (no TTY) it falls back to a dry run, so nothing dies by
accident. In `--json` mode it never prompts: add `--force` if you want the
kill.

PIDs 4 and below are system processes (`System`, `init`, kernel threads) and
are never killed. portkill also refuses to kill itself.

Exit codes:

- `0` - the port is free at exit (or was already free), or `--list` succeeded
- `1` - the port is still in use (dry run, declined, or kill failed)
- `2` - usage error, or the port could not be inspected

## Examples

```sh
# What is on 3000?
portkill 3000 --dry-run

# Kill it, no questions
portkill 3000 --force

# Kill it hard, no graceful step
portkill 3000 --signal SIGKILL --force

# Every listening port and its process
portkill --list

# Machine-readable, for scripts
portkill 5432 --json --force
portkill --list --json
```

Text output:

```
Port 3000 is in use by 2 listeners:
  PID 14404  node.exe  tcp  0.0.0.0:3000
    command: node server.js
  PID 14404  node.exe  tcp  [::]:3000
    command: node server.js
Killed PID 14404.
Port 3000 is now free.
```

## How it finds the process

- **Windows**: `netstat -ano` (falls back to PowerShell
  `Get-NetTCPConnection` when netstat output is unusable, e.g. localized
  output), `tasklist` for process names and `Get-CimInstance` for command
  lines.
- **macOS / Linux**: `lsof -nP -iTCP:<port> -sTCP:LISTEN` (plus UDP), falling
  back to `ss -ltnup`.

Killing uses `taskkill` on Windows and `SIGTERM` (then `SIGKILL` with
`--force`) elsewhere. After a kill, portkill re-checks the port and only
claims it is free when it measured that.

`--list` reuses the same parsers. It leaves command lines out on purpose:
resolving them spawns a process per PID, which is fine for one port but too
slow for a full table.

## Limits (honest ones)

- UDP "listeners" have no connection state, so every process bound to the UDP
  port is treated as a listener.
- Seeing the PID of another user's process needs privileges: on Linux/macOS
  run with `sudo` if `ss` shows no PID, on Windows use an elevated shell for
  processes you do not own.
- Windows `taskkill` without `--force` often cannot stop console processes;
  portkill tells you when that happened and suggests `--force`.
- netstat output is localized on some Windows installs. The parser expects the
  standard column layout; when it cannot read anything it asks PowerShell
  instead.
- It kills a process, not a port: if the process listens on other ports too,
  those go down with it.

## Layout

```
src/
  args.ts    argument parsing and --help
  parse.ts   parsers for netstat / lsof / ss / tasklist / PowerShell output
  find.ts    platform-specific listener discovery (one port, or --list)
  plan.ts    decides which PIDs may be killed
  kill.ts    taskkill / SIGTERM / SIGKILL escalation
  format.ts  text and JSON reports
  completions.ts  bash / zsh / fish / PowerShell completion scripts
  main.ts    orchestration (injectable IO, so tests never kill anything)
  cli.ts     entry point
test/        node:test suites for every module
```

## Development

```sh
npm test          # node --test
node src/cli.ts --help
```

## License

MIT
