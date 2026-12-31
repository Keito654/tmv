using System.Net;
using System.Net.WebSockets;
using System.Security.Cryptography;
using System.Text;
using Microsoft.AspNetCore.Hosting.Server;
using Microsoft.AspNetCore.Hosting.Server.Features;
using Microsoft.AspNetCore.Http.Features;

namespace Tmv;

/// <summary>1つのセッションの画面、文書、ローカルファイルを配信する。</summary>
internal sealed class SessionServer : IAsyncDisposable
{
    private const string PageCsp =
        "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' https: data:; "
        + "connect-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

    // 外部と通信してよいのは本文の画像だけなので、https: を許可しない。許可すると、FirefoxとWebKitでは
    // 要素の referrerpolicy が応答ヘッダーより優先され、tmvのURLの一部か全部が相手に伝わる。
    private const string ActiveFileCsp =
        "sandbox; default-src 'none'; script-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; "
        + "font-src 'self' data:; media-src 'self'; base-uri 'none'; form-action 'none'";

    private readonly WebApplication app;
    private readonly SessionLifetime lifetime;
    private readonly string token = NewSecret();
    private readonly byte[] page;
    private readonly string documentPath;
    private Draft? draft;
    private string? launchCode = NewSecret();

    private SessionServer(string documentPath, int port, Draft? draft, TimeProvider time)
    {
        this.documentPath = documentPath;
        this.draft = draft;
        page = LoadPage(token);
        lifetime = new SessionLifetime(time);

        var builder = WebApplication.CreateEmptyBuilder(new WebApplicationOptions());
        builder.WebHost.UseKestrelCore().ConfigureKestrel(kestrel =>
        {
            kestrel.AddServerHeader = false;
            kestrel.Listen(IPAddress.Loopback, port);
        });
        app = builder.Build();
        app.Run(HandleAsync);
        // SIGTERMなどでOSから終了を求められたとき。
        app.Lifetime.ApplicationStopping.Register(lifetime.End);
    }

    /// <summary>文書を表示するURL。セッションが終わるまで使える。</summary>
    public string Url => $"{Origin}{DocumentUrlPath}";

    /// <summary>1回だけ使えて、<see cref="Url"/> へ転送するURL。ほかの利用者に見えるコマンドライン引数に渡せる。</summary>
    public string LaunchUrl { get; private set; } = "";

    public Task Ended => lifetime.Ended;

    private string Origin { get; set; } = "";

    private string DocumentUrlPath => $"/{token}/view/{FileUrl.FromPath(documentPath)}";

    /// <param name="port">0なら空いているポートを選ぶ。</param>
    /// <param name="draft">元のファイルが保存されるまで、文書の代わりに返す内容。</param>
    public static async Task<SessionServer> StartAsync(string documentPath, int port, Draft? draft, TimeProvider time)
    {
        var server = new SessionServer(documentPath, port, draft, time);
        try
        {
            await server.app.StartAsync();
        }
        catch
        {
            await server.DisposeAsync();
            throw;
        }

        server.Origin = server.app.Services.GetRequiredService<IServer>()
            .Features.GetRequiredFeature<IServerAddressesFeature>().Addresses.Single();
        server.LaunchUrl = $"{server.Origin}/{server.launchCode}";
        return server;
    }

    public async ValueTask DisposeAsync()
    {
        await app.DisposeAsync();
        lifetime.Dispose();
    }

    /// <summary>推測できない128ビットの文字列。</summary>
    private static string NewSecret()
    {
        Span<byte> bytes = stackalloc byte[16];
        if (OperatingSystem.IsWindows())
        {
            RandomNumberGenerator.Fill(bytes);
        }
        else
        {
            // Linuxの RandomNumberGenerator はOpenSSLを読み込む。乱数の源は同じ。
            using var random = File.OpenRead("/dev/urandom");
            random.ReadExactly(bytes);
        }

        return Convert.ToHexStringLower(bytes);
    }

    private static byte[] LoadPage(string token)
    {
        using var reader = new StreamReader(OpenResource("index.html")!);
        return Encoding.UTF8.GetBytes(reader.ReadToEnd().Replace("__TMV_TOKEN__", token, StringComparison.Ordinal));
    }

    private static Stream? OpenResource(string name) => typeof(SessionServer).Assembly.GetManifestResourceStream(name);

    private Task HandleAsync(HttpContext context)
    {
        var request = context.Request;
        var headers = context.Response.Headers;
        headers["Referrer-Policy"] = "no-referrer";
        headers.XContentTypeOptions = "nosniff";
        headers.CacheControl = "no-store";

        if (request.Host.Host.ToLowerInvariant() is not ("127.0.0.1" or "localhost" or "[::1]"))
        {
            return WriteMessageAsync(context, StatusCodes.Status403Forbidden, "このホスト名では接続できません。");
        }

        // Request.Path は %2F だけを復号しないので、名前に % を含むファイルを区別できない。
        var target = context.Features.GetRequiredFeature<IHttpRequestFeature>().RawTarget.Split('?', 2)[0];
        if (target.Split('/', 4) is not ["", var secret, .. var route])
        {
            return NotFoundAsync(context);
        }

        if (route is [] && HttpMethods.IsGet(request.Method) && TryUseLaunchCode(secret))
        {
            context.Response.Redirect(DocumentUrlPath);
            return Task.CompletedTask;
        }

        if (!SecretEquals(secret, token))
        {
            return NotFoundAsync(context);
        }

        return (request.Method, route) switch
        {
            ("GET", ["view", _]) => ServePageAsync(context),
            ("GET", ["doc", var path]) => ServeDocumentAsync(context, path),
            ("GET", ["file", var path]) => ServeFileAsync(context, path),
            ("GET", ["assets", var name]) => ServeAssetAsync(context, name),
            ("GET", ["presence", var path]) => TrackPresenceAsync(context, path),
            ("POST", ["leave"]) => LeaveAsync(context),
            _ => NotFoundAsync(context),
        };
    }

    private bool TryUseLaunchCode(string candidate)
    {
        var code = Volatile.Read(ref launchCode);
        return code is not null
            && SecretEquals(candidate, code)
            && Interlocked.CompareExchange(ref launchCode, null, code) == code;
    }

    private static bool SecretEquals(string candidate, string secret) =>
        CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(candidate), Encoding.UTF8.GetBytes(secret));

    private Task ServePageAsync(HttpContext context)
    {
        context.Response.ContentType = "text/html; charset=utf-8";
        context.Response.ContentLength = page.Length;
        context.Response.Headers.ContentSecurityPolicy = PageCsp;
        return context.Response.Body.WriteAsync(page).AsTask();
    }

    private static async Task ServeAssetAsync(HttpContext context, string name)
    {
        await using var asset = OpenResource($"{name}.gz");
        if (asset is null)
        {
            await NotFoundAsync(context);
            return;
        }

        context.Response.ContentType = Path.GetExtension(name) switch
        {
            ".js" => "text/javascript; charset=utf-8",
            ".css" => "text/css; charset=utf-8",
            _ => "application/octet-stream",
        };
        context.Response.ContentLength = asset.Length;
        context.Response.Headers.ContentEncoding = "gzip";
        context.Response.Headers.CacheControl = "private, max-age=31536000, immutable";
        // 既定では、資産の長さに合わせたバッファーを借り、使った長さの種類だけプールに残る。
        await asset.CopyToAsync(context.Response.Body, 4096);
    }

    /// <summary>文書を、版を添えて返す。<c>If-Match</c> で版を指定した要求には、その版の内容だけを返す。</summary>
    private async Task ServeDocumentAsync(HttpContext context, string encodedPath)
    {
        if (FileUrl.ToPath(encodedPath) is not { } path)
        {
            await NotFoundAsync(context);
            return;
        }

        DocumentContent? content = null;
        Exception? error = null;
        try
        {
            content = await ReadDocumentAsync(path);
        }
        catch (Exception e) when (LocalFile.IsReadError(e))
        {
            error = e;
        }

        using (content)
        {
            var version = content?.Version ?? DocumentContent.UnreadableVersion;
            var wanted = context.Request.Headers.IfMatch.ToString();
            if (wanted is not "" && wanted != version)
            {
                await WriteMessageAsync(context, StatusCodes.Status412PreconditionFailed, "文書が書き換えられました。");
                return;
            }

            context.Response.Headers.ETag = version;
            if (content is null)
            {
                await WriteReadErrorAsync(context, path, error!);
                return;
            }

            context.Response.ContentType = "application/octet-stream";
            context.Response.ContentLength = content.Bytes.Length;
            await context.Response.Body.WriteAsync(content.Bytes);
        }
    }

    /// <summary>画面が文書として見せる内容。元のファイルが保存されるまでは、下書きになる。</summary>
    private async Task<DocumentContent> ReadDocumentAsync(string path) =>
        path == documentPath && UnsavedDraft() is { } unsaved
            ? DocumentContent.Of(unsaved)
            : await DocumentContent.ReadAsync(path, documentPath);

    /// <summary>文書の代わりに見せる下書き。元のファイルが保存されたら捨て、その後でファイルが消えても戻さない。</summary>
    private Draft? UnsavedDraft()
    {
        var unsaved = draft;
        if (unsaved?.FileSavedAt is not { } before)
        {
            return unsaved;
        }

        try
        {
            var savedAt = LocalFile.SavedAt(documentPath);
            // 古い版を書き戻しても保存なので、新しいかどうかでは決めない。
            if (savedAt != before && savedAt != DateTime.MinValue)
            {
                unsaved = draft = null;
            }

            return unsaved;
        }
        catch (Exception e) when (LocalFile.IsReadError(e))
        {
            // 保存されたかどうか分からない。下書きは残したまま、ファイルを開けない理由を見せる。
            return null;
        }
    }

    private async Task ServeFileAsync(HttpContext context, string encodedPath)
    {
        if (FileUrl.ToPath(encodedPath) is not { } path)
        {
            await NotFoundAsync(context);
            return;
        }

        try
        {
            await using var file = LocalFile.OpenRead(path, documentPath);
            await ServeRawAsync(context, file);
        }
        catch (Exception e) when (LocalFile.IsReadError(e) && !context.Response.HasStarted)
        {
            await WriteReadErrorAsync(context, path, e);
        }
    }

    private static async Task ServeRawAsync(HttpContext context, FileStream file)
    {
        var contentType = await LocalFile.DetectContentTypeAsync(file);
        if (LocalFile.IsActiveContent(contentType))
        {
            context.Response.Headers.ContentSecurityPolicy = ActiveFileCsp;
        }

        await TypedResults.Stream(file, contentType, enableRangeProcessing: true).ExecuteAsync(context);
    }

    /// <summary>ページが開いている間つないでおく接続。在席を数え、ページの文書が保存されるたびに、その版を知らせる。</summary>
    private async Task TrackPresenceAsync(HttpContext context, string encodedPath)
    {
        if (WebSocketHandshake.RequestKey(context) is not { } key || PageId(context) is not { } id)
        {
            await WriteMessageAsync(context, StatusCodes.Status400BadRequest, "WebSocketで接続してください。");
            return;
        }

        // 接続の確立をページに返す前に数える。返した後では、直後の切断や期限と前後しうる。
        lifetime.Connect(id);
        try
        {
            using var socket = await WebSocketHandshake.AcceptAsync(context, key);
            using var closed = CancellationTokenSource.CreateLinkedTokenSource(app.Lifetime.ApplicationStopping);
            var announcing = AnnounceVersionsAsync(socket, FileUrl.ToPath(encodedPath), closed.Token);
            try
            {
                await WaitForCloseAsync(socket, app.Lifetime.ApplicationStopping);
                // 相手が閉じ終えた時点で切断を処理済みにするため、返事より先に数え直す。
                lifetime.Disconnect(id);
            }
            finally
            {
                await closed.CancelAsync();
                await announcing;
            }

            await socket.CloseOutputAsync(WebSocketCloseStatus.NormalClosure, null, CancellationToken.None);
        }
        catch (Exception e) when (e is WebSocketException or OperationCanceledException or IOException)
        {
            // 相手が閉じる手順を踏まずに消えた。
        }
        finally
        {
            lifetime.Disconnect(id);
        }
    }

    /// <summary>
    /// つないだときと、保存が落ち着くたびに、文書の版を送る。前と同じ版でも送る。
    /// 前の知らせで取りに来たページを、次の保存の途中だからと断っていることがあるため。
    /// </summary>
    private async Task AnnounceVersionsAsync(WebSocket socket, string? path, CancellationToken closed)
    {
        var neverChanges = path == documentPath && draft is { FileSavedAt: null };
        if (path is null || neverChanges || !LocalFile.IsAllowed(path, documentPath))
        {
            return;
        }

        using var watch = new SaveWatch(path);
        try
        {
            while (true)
            {
                await watch.WaitUntilSettledAsync(closed);
                var version = await ReadVersionAsync(path);
                if (watch.HasChanged())
                {
                    // 読む間に次の保存が始まった。書きかけや空の版を知らせない。
                    continue;
                }

                var message = Encoding.ASCII.GetBytes(version);
                await socket.SendAsync(message, WebSocketMessageType.Text, endOfMessage: true, CancellationToken.None);
                while (!await watch.WaitForChangeAsync(version is not DocumentContent.UnreadableVersion, closed))
                {
                    // ほかのプログラムが占有をやめて開けるようになっても、日時と大きさは変わらない。
                    if (version is DocumentContent.UnreadableVersion && await ReadVersionAsync(path) != version)
                    {
                        break;
                    }
                }
            }
        }
        catch (OperationCanceledException)
        {
            // ページが閉じられた。
        }
    }

    private async Task<string> ReadVersionAsync(string path)
    {
        try
        {
            using var content = await ReadDocumentAsync(path);
            return content.Version;
        }
        catch (Exception e) when (LocalFile.IsReadError(e))
        {
            return DocumentContent.UnreadableVersion;
        }
    }

    private static async Task WaitForCloseAsync(WebSocket socket, CancellationToken stopping)
    {
        var buffer = new byte[16];
        while ((await socket.ReceiveAsync(buffer, stopping)).MessageType != WebSocketMessageType.Close)
        {
        }
    }

    private Task LeaveAsync(HttpContext context)
    {
        if (PageId(context) is not { } id)
        {
            return WriteMessageAsync(context, StatusCodes.Status400BadRequest, "idがありません。");
        }

        lifetime.Leave(id);
        context.Response.StatusCode = StatusCodes.Status204NoContent;
        return Task.CompletedTask;
    }

    private static string? PageId(HttpContext context) =>
        context.Request.Query["id"] is [{ Length: > 0 and <= 64 } id] ? id : null;

    private static Task NotFoundAsync(HttpContext context) =>
        WriteMessageAsync(context, StatusCodes.Status404NotFound, "見つかりません。tmvが表示したURLをそのまま開いてください。");

    private static Task WriteReadErrorAsync(HttpContext context, string path, Exception e)
    {
        var (status, message) = LocalFile.DescribeReadError(path, e);
        return WriteMessageAsync(context, status, message);
    }

    private static Task WriteMessageAsync(HttpContext context, int status, string message)
    {
        context.Response.StatusCode = status;
        context.Response.ContentType = "text/plain; charset=utf-8";
        return context.Response.WriteAsync(message);
    }
}
