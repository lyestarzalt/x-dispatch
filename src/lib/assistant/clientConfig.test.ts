import { describe, expect, it } from 'vitest';
import { clientConfigDisplayPath } from './clientConfig';

describe('clientConfigDisplayPath', () => {
  it('writes the path the way each operating system does', () => {
    expect(clientConfigDisplayPath('claude-desktop', 'darwin')).toBe(
      '~/Library/Application Support/Claude/claude_desktop_config.json'
    );
    expect(clientConfigDisplayPath('claude-desktop', 'win32')).toBe(
      '%APPDATA%\\Claude\\claude_desktop_config.json'
    );
    expect(clientConfigDisplayPath('claude-desktop', 'linux')).toBe(
      '~/.config/Claude/claude_desktop_config.json'
    );
    expect(clientConfigDisplayPath('cursor', 'darwin')).toBe('~/.cursor/mcp.json');
    expect(clientConfigDisplayPath('cursor', 'win32')).toBe('%USERPROFILE%\\.cursor\\mcp.json');
    expect(clientConfigDisplayPath('lm-studio', 'darwin')).toBe('~/.lmstudio/mcp.json');
    expect(clientConfigDisplayPath('lm-studio', 'win32')).toBe(
      '%USERPROFILE%\\.lmstudio\\mcp.json'
    );
    expect(clientConfigDisplayPath('vscode', 'linux')).toBe('~/.config/Code/User/mcp.json');
  });

  it('has no file for an app set up from the terminal', () => {
    expect(clientConfigDisplayPath('claude-code', 'darwin')).toBeNull();
  });
});
