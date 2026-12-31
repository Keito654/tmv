using System.Net.WebSockets;
using Microsoft.Extensions.Time.Testing;

namespace Tmv.Tests;

/// <summary>実際に待ち受けるセッションと、そこにつなぐページの代わり。</summary>
internal sealed class TestSession : IAsyncDisposable
{
    private readonly DirectoryInfo folder = Directory.CreateTempSubdirectory("tmv-tests-");

    public DeadlineRecordingTime Time { get; } = new();

    public HttpClient Http { get; } = new(new SocketsHttpHandler { AllowAutoRedirect = false });

    public SessionServer Server { get; private set; } = null!;

    /// <summary><c>http://127.0.0.1:{port}/{token}</c></summary>
    public string Root => Server.Url[..Server.Url.IndexOf("/view/", StringComparison.Ordinal)];

    /// <param name="openAs">文書のパスを、同じファイルを指す別のパスに変えて開く。</param>
    /// <param name="draft">標準入力で渡された内容。文書が、その元のファイルになる。</param>
    public static async Task<TestSession> StartAsync(
        string documentName = "a.md", string content = "# 見出し", Func<string, string>? openAs = null, Draft? draft = null)
    {
        var session = new TestSession();
        var document = session.Write(documentName, content);
        document = openAs?.Invoke(document) ?? document;
        session.Server = await SessionServer.StartAsync(document, 0, draft, session.Time);
        return session;
    }

    public string Write(string name, string content) => Write(name, System.Text.Encoding.UTF8.GetBytes(content));

    public string Write(string name, byte[] content)
    {
        var path = PathOf(name);
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        File.WriteAllBytes(path, content);
        return path;
    }

    /// <summary>tmvがコマンドの引数を直すのと同じように、Windowsでは区切りを「\」にそろえる。</summary>
    public string PathOf(string name) => Path.GetFullPath(name, folder.FullName);

    public Task<HttpResponseMessage> GetAsync(string route, string path) =>
        Http.GetAsync(new Uri($"{Root}/{route}/{FileUrl.FromPath(path)}"), TestContext.Current.CancellationToken);

    public async Task<ClientWebSocket> OpenPageAsync(string id)
    {
        var socket = new ClientWebSocket();
        await socket.ConnectAsync(
            new Uri($"{Server.Url.Replace("/view/", "/presence/", StringComparison.Ordinal)}?id={id}".Replace("http:", "ws:", StringComparison.Ordinal)),
            TestContext.Current.CancellationToken);
        return socket;
    }

    /// <summary>閉じる手順を最後まで行う。戻った時点で、サーバーは切断を処理し終えている。</summary>
    public static Task ClosePageAsync(ClientWebSocket socket) =>
        socket.CloseAsync(WebSocketCloseStatus.NormalClosure, null, TestContext.Current.CancellationToken);

    public async Task SendLeaveAsync(string id)
    {
        using var response = await Http.PostAsync(
            new Uri($"{Root}/leave?id={id}"), null, TestContext.Current.CancellationToken);
        response.EnsureSuccessStatusCode();
    }

    public async ValueTask DisposeAsync()
    {
        Http.Dispose();
        await Server.DisposeAsync();
        folder.Delete(recursive: true);
    }
}

/// <summary>手で進める時計。通知なしの切断をサーバーが処理したことを、期限の張り替えで知る。</summary>
internal sealed class DeadlineRecordingTime : FakeTimeProvider
{
    private volatile object? lastDueTime;

    public override ITimer CreateTimer(TimerCallback callback, object? state, TimeSpan dueTime, TimeSpan period)
    {
        lastDueTime = dueTime;
        return new RecordingTimer(this, base.CreateTimer(callback, state, dueTime, period));
    }

    public async Task WaitForDeadlineAsync(TimeSpan dueTime)
    {
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(TestContext.Current.CancellationToken);
        timeout.CancelAfter(TimeSpan.FromSeconds(10));
        while (!dueTime.Equals(lastDueTime))
        {
            await Task.Delay(5, timeout.Token);
        }
    }

    private sealed class RecordingTimer(DeadlineRecordingTime time, ITimer inner) : ITimer
    {
        public bool Change(TimeSpan dueTime, TimeSpan period)
        {
            var changed = inner.Change(dueTime, period);
            time.lastDueTime = dueTime;
            return changed;
        }

        public void Dispose() => inner.Dispose();

        public ValueTask DisposeAsync() => inner.DisposeAsync();
    }
}
