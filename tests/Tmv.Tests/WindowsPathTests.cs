using System.Globalization;
using System.IO.Pipes;
using System.Net;

namespace Tmv.Tests;

/// <summary>Windowsでは、共有フォルダーのパスを開くだけで、相手のサーバーに利用者の資格情報を送る。</summary>
public class WindowsPathTests
{
    private static CancellationToken Cancellation => TestContext.Current.CancellationToken;

    [Theory]
    [InlineData("doc", "localhost")]
    [InlineData("file", "LOCALHOST")]
    public async Task Share_on_the_host_of_the_document_is_served(string route, string host)
    {
        Assert.SkipUnless(OperatingSystem.IsWindows(), "UNCパスはWindowsだけにある");
        await using var session = await TestSession.StartAsync(openAs: path => Share("localhost", path));
        var path = Share(host, session.PathOf("a.md"));
        Assert.SkipUnless(File.Exists(path), "管理共有を使えない");

        using var response = await session.GetAsync(route, path);

        Assert.Equal("# 見出し", await response.Content.ReadAsStringAsync(Cancellation));
    }

    [Theory]
    [InlineData("doc", false)]
    [InlineData("file", false)]
    [InlineData("doc", true)]
    [InlineData("file", true)]
    public async Task Other_host_is_refused_without_being_contacted(string route, bool documentIsOnShare)
    {
        Assert.SkipUnless(OperatingSystem.IsWindows(), "UNCパスはWindowsだけにある");
        await using var session = await TestSession.StartAsync(
            openAs: path => documentIsOnShare ? Share("localhost", path) : path);
        // 「~」を含むパスは、Path.GetFullPath に渡すだけでも相手に接続する。
        var name = $"tmv-tests~{Guid.NewGuid():N}";
        await using var host = new NamedPipeServerStream(
            name, PipeDirection.InOut, 1, PipeTransmissionMode.Byte, PipeOptions.Asynchronous);
        var contacted = host.WaitForConnectionAsync(Cancellation);

        using var response = await session.GetAsync(route, $@"\\127.0.0.1\pipe\{name}");

        Assert.False(contacted.IsCompleted);
        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
    }

    [Theory]
    [InlineData(@"\\localhost\{0}$\{1}")]
    [InlineData(@"\\?\{0}:\{1}")]
    [InlineData(@"\\.\{0}:\{1}")]
    [InlineData(@"\??\{0}:\{1}")]
    [InlineData(@"\\?\UNC\localhost\{0}$\{1}")]
    [InlineData(@"\\.\UNC\localhost\{0}$\{1}")]
    [InlineData(@"\??\UNC\localhost\{0}$\{1}")]
    [InlineData(@"{0}:\{1}\..\nul")]
    public async Task Path_that_leaves_the_local_drives_is_refused(string format)
    {
        Assert.SkipUnless(OperatingSystem.IsWindows(), "デバイスのパスはWindowsだけにある");
        await using var session = await TestSession.StartAsync();
        var document = session.PathOf("a.md");
        var path = Uri.EscapeDataString(string.Format(CultureInfo.InvariantCulture, format, document[0], document[3..]));

        foreach (var route in new[] { "doc", "file" })
        {
            using var response = await session.Http.GetAsync(new Uri($"{session.Root}/{route}/{path}"), Cancellation);
            Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
        }
    }

    /// <summary>ローカルのファイルを、Windowsが既定で用意する管理共有のパスで表す。</summary>
    private static string Share(string host, string path) => $@"\\{host}\{path[0]}$\{path[3..]}";
}
