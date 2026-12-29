using System.Text;

namespace Tmv;

/// <summary>ローカルファイルの読み取り。読めない理由は利用者向けの文で表す。</summary>
internal static class LocalFile
{
    public static FileStream OpenRead(string path) => new(path, new FileStreamOptions
    {
        // 開いている間も、編集中のエディターが保存や置き換えをできるようにする。
        Share = FileShare.ReadWrite | FileShare.Delete,
        Options = FileOptions.Asynchronous | FileOptions.SequentialScan,
        BufferSize = 0,
    });

    public static bool IsReadError(Exception e) => e is IOException or UnauthorizedAccessException;

    public static (int Status, string Message) DescribeReadError(string path, Exception e) => e switch
    {
        _ when Directory.Exists(path) => (StatusCodes.Status404NotFound, $"フォルダーは表示できません: {path}"),
        FileNotFoundException or DirectoryNotFoundException => (StatusCodes.Status404NotFound, $"ファイルが見つかりません: {path}"),
        UnauthorizedAccessException => (StatusCodes.Status403Forbidden, $"ファイルを読む権限がありません: {path}"),
        _ => (StatusCodes.Status500InternalServerError, $"ファイルを読めませんでした: {path}"),
    };

    /// <summary>BOM付きUTF-16ならUTF-8に直し、UTF-8ならBOMを除いて返す。</summary>
    public static async Task<Stream> AsUtf8Async(FileStream file)
    {
        var head = new byte[3];
        var length = await file.ReadAtLeastAsync(head, head.Length, throwOnEndOfStream: false);
        var (encoding, bomLength) = head.AsSpan(0, length) switch
        {
            [0xEF, 0xBB, 0xBF] => (Encoding.UTF8, 3),
            [0xFF, 0xFE, ..] => (Encoding.Unicode, 2),
            [0xFE, 0xFF, ..] => (Encoding.BigEndianUnicode, 2),
            _ => (Encoding.UTF8, 0),
        };
        file.Position = bomLength;
        return encoding == Encoding.UTF8 ? file : Encoding.CreateTranscodingStream(file, encoding, Encoding.UTF8);
    }

    public static async Task<string> DetectContentTypeAsync(FileStream file)
    {
        if (ContentTypeByExtension(file.Name) is { } known)
        {
            return known;
        }

        var head = new byte[8000];
        var length = await file.ReadAtLeastAsync(head, head.Length, throwOnEndOfStream: false);
        file.Position = 0;
        return LooksLikeText(head.AsSpan(0, length)) ? "text/plain; charset=utf-8" : "application/octet-stream";
    }

    /// <summary>ページとして開くとスクリプトを実行できる形式か。</summary>
    public static bool IsActiveContent(string contentType) =>
        contentType is "text/html" or "application/xhtml+xml" or "image/svg+xml" or "text/xml";

    /// <summary>NULを含まなければテキストとみなす。UTF-16は、ブラウザーと同じくBOMで見分ける。</summary>
    private static bool LooksLikeText(ReadOnlySpan<byte> head) =>
        head is [0xFF, 0xFE, ..] or [0xFE, 0xFF, ..] || !head.Contains((byte)0);

    /// <summary>
    /// ブラウザーに種類を伝える必要がある形式だけを並べる。スクリプトはここに加えない。
    /// text/plain になり、nosniff と合わせて実行できなくなる。
    /// </summary>
    private static string? ContentTypeByExtension(string path) => Path.GetExtension(path).ToLowerInvariant() switch
    {
        ".html" or ".htm" => "text/html",
        ".xhtml" or ".xht" => "application/xhtml+xml",
        ".svg" => "image/svg+xml",
        ".xml" or ".xsl" or ".xslt" or ".rss" or ".atom" => "text/xml",
        ".css" => "text/css",
        ".png" => "image/png",
        ".apng" => "image/apng",
        ".jpg" or ".jpeg" or ".jfif" => "image/jpeg",
        ".gif" => "image/gif",
        ".webp" => "image/webp",
        ".avif" => "image/avif",
        ".bmp" => "image/bmp",
        ".ico" => "image/x-icon",
        ".pdf" => "application/pdf",
        ".mp4" or ".m4v" => "video/mp4",
        ".webm" => "video/webm",
        ".mov" => "video/quicktime",
        ".mp3" => "audio/mpeg",
        ".m4a" => "audio/mp4",
        ".wav" => "audio/wav",
        ".ogg" or ".oga" => "audio/ogg",
        ".flac" => "audio/flac",
        ".woff" => "font/woff",
        ".woff2" => "font/woff2",
        ".ttf" => "font/ttf",
        ".otf" => "font/otf",
        _ => null,
    };
}
