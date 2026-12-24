// The public address of the backend can carry a path (https://app.example.com/api):
// new URL('/mcp', address) would drop it, and clients would be sent to the interface
const backend = () => new URL(process.env.NEXT_PUBLIC_BACKEND_URL!);

const backendPath = () => backend().pathname.replace(/\/+$/, '');

export const publicMcpUrl = (path: string) =>
  new URL(backendPath() + path, backend()).toString();

// RFC 8414 and RFC 9728 put the well-known part before the whole path of the
// public address (/.well-known/oauth-protected-resource/api/mcp-oauth): the path
// as this server knows it, whether the proxy kept the prefix or not
export const internalMcpPath = (path: string) => {
  const prefix = backendPath();
  if (!prefix || (path !== prefix && !path.startsWith(`${prefix}/`))) {
    return path;
  }
  return path.slice(prefix.length) || '/';
};
