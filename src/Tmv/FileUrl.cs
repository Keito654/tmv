namespace Tmv;

/// <summary>
/// 絶対パスとURLの経路を変換する。区切りごとに符号化するので、文書の相対リンクは
/// ブラウザーのURL解決だけで正しいファイルを指す。
/// </summary>
internal static class FileUrl
{
    /// <summary><c>/a/b.md</c> は <c>a/b.md</c>、<c>C:\a\b.md</c> は <c>C:/a/b.md</c>、<c>\\s\a.md</c> は <c>/s/a.md</c>。</summary>
    public static string FromPath(string fullPath)
    {
        var path = OperatingSystem.IsWindows() ? fullPath.Replace('\\', '/') : fullPath;
        var segments = (path.StartsWith('/') ? path[1..] : path).Split('/');
        return string.Join('/', segments.Select(s => Uri.EscapeDataString(s).Replace("%3A", ":", StringComparison.Ordinal)));
    }

    /// <summary>ファイルを指せない経路なら <c>null</c>。</summary>
    public static string? ToPath(string encoded)
    {
        var decoded = Uri.UnescapeDataString(encoded);
        var path = OperatingSystem.IsWindows()
            ? (decoded.StartsWith('/') ? "/" + decoded : decoded).Replace('/', '\\')
            : "/" + decoded;
        return Path.IsPathFullyQualified(path) && !path.Contains('\0') ? path : null;
    }
}
