export const SHELLS = ["bash", "zsh", "fish", "powershell"] as const;

export type Shell = (typeof SHELLS)[number];

/** Accepts the common alias "pwsh" for PowerShell. */
export function parseShell(raw: string): Shell | null {
  if (raw === "pwsh") return "powershell";
  return (SHELLS as readonly string[]).includes(raw) ? (raw as Shell) : null;
}

const FLAGS: Record<Shell, string[]> = {
  bash: ["--list", "--signal", "--json", "--dry-run", "--force", "-f", "--help", "-h"],
  zsh: ["--list", "--signal", "--json", "--dry-run", "--force", "-f", "--help", "-h"],
  fish: ["--list", "--signal", "--json", "--dry-run", "--force", "-f", "--help", "-h"],
  powershell: ["--list", "--signal", "--json", "--dry-run", "--force", "-f", "--help", "-h"],
};

function bash(): string {
  return `# bash completion for portkill
# Install: portkill completions bash > /etc/bash_completion.d/portkill
# or for one session: source <(portkill completions bash)
_portkill() {
  local cur
  cur="\${COMP_WORDS[COMP_CWORD]}"
  if [[ \${COMP_WORDS[1]} == "completions" ]]; then
    COMPREPLY=( $(compgen -W "${SHELLS.join(" ")}" -- "$cur") )
    return 0
  fi
  if [[ "$cur" == -* ]]; then
    COMPREPLY=( $(compgen -W "${FLAGS.bash.join(" ")}" -- "$cur") )
    return 0
  fi
  if [[ \${COMP_CWORD} -eq 1 ]]; then
    COMPREPLY=( $(compgen -W "completions" -- "$cur") )
  fi
}
complete -o default -F _portkill portkill
`;
}

function zsh(): string {
  return `#compdef portkill
# zsh completion for portkill
# Install: portkill completions zsh > "\${fpath[1]}/_portkill"
_portkill() {
  local -a shells
  shells=(${SHELLS.join(" ")})
  if [[ \${words[2]} == "completions" ]]; then
    _describe -t shells 'shell' shells
    return
  fi
  _arguments -s \\
    '(-f --force)'{-f,--force}'[Kill listeners without asking for confirmation]' \\
    '--list[List every listening port with its process]' \\
    '--signal[Signal to send first]:signal:(SIGTERM SIGKILL)' \\
    '--dry-run[Only report what is listening; never kill]' \\
    '--json[Print a machine-readable report]' \\
    '(-h --help)'{-h,--help}'[Show help]' \\
    '1:port:' \\
    '2:subcommand:(completions)'
}
_portkill "$@"
`;
}

function fish(): string {
  return `# fish completion for portkill
# Install: portkill completions fish > ~/.config/fish/completions/portkill.fish
complete -c portkill -f
complete -c portkill -l list -d 'List every listening port with its process'
complete -c portkill -l signal -x -a 'SIGTERM SIGKILL' -d 'Signal to send first'
complete -c portkill -l json -d 'Print a machine-readable report'
complete -c portkill -l dry-run -d 'Only report what is listening; never kill'
complete -c portkill -l force -s f -d 'Kill listeners without asking for confirmation'
complete -c portkill -l help -s h -d 'Show help'
complete -c portkill -n 'not __fish_seen_subcommand_from completions' -a completions -d 'Print a shell completion script'
complete -c portkill -n '__fish_seen_subcommand_from completions' -a '${SHELLS.join(" ")}'
`;
}

function powershell(): string {
  return `# PowerShell completion for portkill
# Install: add this to your $PROFILE, or:
#   portkill completions powershell | Out-String | Invoke-Expression
Register-ArgumentCompleter -Native -CommandName portkill -ScriptBlock {
  param($wordToComplete, $commandAst, $cursorPosition)
  $elements = $commandAst.CommandElements | ForEach-Object { $_.ToString() }
  $candidates = if ($elements -contains 'completions') {
    @('${SHELLS.join("', '")}')
  } else {
    @('${FLAGS.powershell.join("', '")}', 'completions')
  }
  $candidates | Where-Object { $_ -like "$wordToComplete*" } | ForEach-Object {
    [System.Management.Automation.CompletionResult]::new($_, $_, 'ParameterValue', $_)
  }
}
`;
}

const GENERATORS: Record<Shell, () => string> = { bash, zsh, fish, powershell };

export function completion(shell: Shell): string {
  return GENERATORS[shell]();
}
