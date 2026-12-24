import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  internalMcpPath,
  publicMcpUrl,
} from '@gitroom/nestjs-libraries/chat/mcp.urls';

afterEach(() => vi.unstubAllEnvs());

describe('addresses of the MCP sign-in', () => {
  it('keeps the path of the backend', () => {
    vi.stubEnv('NEXT_PUBLIC_BACKEND_URL', 'https://app.example.com/api');
    expect(publicMcpUrl('/mcp-oauth-dynamic')).toBe(
      'https://app.example.com/api/mcp-oauth-dynamic'
    );
    expect(internalMcpPath('/api/mcp-oauth-dynamic')).toBe(
      '/mcp-oauth-dynamic'
    );
    // the address given by the versions that dropped the path
    expect(internalMcpPath('/mcp-oauth-dynamic')).toBe('/mcp-oauth-dynamic');
    expect(internalMcpPath('/apis/mcp-oauth')).toBe('/apis/mcp-oauth');
    expect(internalMcpPath('/api')).toBe('/');
  });

  it('changes nothing for a backend on its own domain', () => {
    vi.stubEnv('NEXT_PUBLIC_BACKEND_URL', 'https://api.example.com');
    expect(publicMcpUrl('/mcp-oauth')).toBe('https://api.example.com/mcp-oauth');
    expect(internalMcpPath('/mcp-oauth')).toBe('/mcp-oauth');
    expect(internalMcpPath('/')).toBe('/');
  });
});
