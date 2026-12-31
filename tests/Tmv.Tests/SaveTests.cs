using System.Net;
using System.Net.Http.Headers;
using System.Net.WebSockets;
using System.Runtime.Versioning;
using System.Text;

namespace Tmv.Tests;

/// <summary>開いているページに、文書の版を知らせる。ページは、知らせてきた版を指定して文書を取り直す。</summary>
public class SaveTests
{
    private const string Unreadable = "\"unreadable\"";

    private static CancellationToken Cancellation => TestContext.Current.CancellationToken;

    /// <summary>エディターの保存のしかた。</summary>
    private static readonly Dictionary<string, Action<string, string>> Styles = new()
    {
        ["直接書き込む"] = File.WriteAllText,
        ["一時ファイルで置き換える"] = (path, content) =>
        {
            File.WriteAllText(path + ".tmp", content);
            File.Move(path + ".tmp", path, overwrite: true);
        },
        ["元のファイルをよけて、新しく作る"] = (path, content) =>
        {
            File.Move(path, path + "~", overwrite: true);
            File.WriteAllText(path, content);
        },
    };

    public static TheoryData<string> StyleNames => [.. Styles.Keys];

    [Theory]
    [MemberData(nameof(StyleNames))]
    public async Task Every_save_announces_the_version_of_the_saved_content(string style)
    {
        await using var session = await TestSession.StartAsync(content: "# 0");
        using var page = await session.OpenPageAsync("a");
        await WaitForContentAsync(session, page, "# 0");

        foreach (var content in new[] { "# 1", "# 2", "# 3" })
        {
            Styles[style](session.PathOf("a.md"), content);
            await WaitForContentAsync(session, page, content);
        }
    }

    /// <summary>
    /// Windowsでは、だれかが開いているファイルを置き換えられない。エディターが一時ファイルを作った合図で
    /// 文書を開くと、続く置き換えと重なる。1回では重ならないことがあるので、繰り返す。
    /// </summary>
    [Fact]
    public async Task Page_never_makes_a_replacing_save_fail()
    {
        var body = new string('a', 50_000);
        await Task.WhenAll(Enumerable.Range(0, 8).Select(async _ =>
        {
            await using var session = await TestSession.StartAsync(content: $"# 0 {body}");
            using var page = await session.OpenPageAsync("a");
            for (var i = 0; i < 10; i++)
            {
                // 読み終えるのを待つので、保存の後の読み取りとは重ならない。
                await WaitForContentAsync(session, page, $"# {i} {body}");
                Styles["一時ファイルで置き換える"](session.PathOf("a.md"), $"# {i + 1} {body}");
            }
        }));
    }

    [Fact]
    public async Task Last_of_successive_saves_is_announced()
    {
        await using var session = await TestSession.StartAsync(content: "# 0");
        using var page = await session.OpenPageAsync("a");

        // 大きさが同じ保存は、更新日時まで同じになることがある。
        for (var i = 10; i < 60; i++)
        {
            session.Write("a.md", $"# {i}");
            await Task.Delay(i % 7, Cancellation);
        }

        await WaitForContentAsync(session, page, "# 59");
    }

    [Fact]
    public async Task Page_opened_later_learns_the_current_version()
    {
        await using var session = await TestSession.StartAsync(content: "# 0");
        using (var before = await session.OpenPageAsync("before"))
        {
            await WaitForContentAsync(session, before, "# 0");
            await TestSession.ClosePageAsync(before);
        }

        session.Write("a.md", "# 切れている間の保存");

        using var after = await session.OpenPageAsync("after");
        await WaitForContentAsync(session, after, "# 切れている間の保存");
    }

    /// <summary>
    /// Linuxでは続けて書き込むと、Windowsでは書き込むプログラムがファイルを閉じるまで、更新日時も大きさも
    /// 変わらないことがある。
    /// </summary>
    [Fact]
    public async Task Save_that_keeps_the_date_and_the_size_is_announced()
    {
        await using var session = await TestSession.StartAsync(content: "# 1");
        using var page = await session.OpenPageAsync("a");
        await WaitForContentAsync(session, page, "# 1");
        var savedAt = File.GetLastWriteTimeUtc(session.PathOf("a.md"));

        File.SetLastWriteTimeUtc(session.Write("a.md", "# 2"), savedAt);

        await WaitForContentAsync(session, page, "# 2");
    }

    [Fact]
    public async Task Changes_to_other_files_are_not_announced()
    {
        await using var session = await TestSession.StartAsync(content: "# 1");
        using var page = await session.OpenPageAsync("a");
        var next = ReceiveVersionAsync(page);
        // macOSでは、見張り始める前に作ったファイルの通知も届く。
        while (await Task.WhenAny(next, Task.Delay(500, Cancellation)) == next)
        {
            await next;
            next = ReceiveVersionAsync(page);
        }

        session.Write("b.md", "# ほかの文書");
        await Task.Delay(500, Cancellation);

        Assert.False(next.IsCompleted);
        session.Write("a.md", "# 2");
        await next;
    }

    /// <summary>前の知らせで取りに来たページを、保存の途中だからと断っていることがある。</summary>
    [Fact]
    public async Task Saving_the_same_content_announces_the_same_version_again()
    {
        await using var session = await TestSession.StartAsync(content: "# 同じ内容");
        using var page = await session.OpenPageAsync("a");
        var version = await ReceiveVersionAsync(page);

        session.Write("a.md", "# 同じ内容");

        Assert.Equal(version, await ReceiveVersionAsync(page));
    }

    [Fact]
    public async Task Version_stays_the_same_while_the_content_is_the_same()
    {
        await using var session = await TestSession.StartAsync(content: "# 同じ内容");
        using var before = await GetAsync(session);

        File.Delete(session.PathOf("a.md"));
        File.SetLastWriteTimeUtc(session.Write("a.md", "# 同じ内容"), new DateTime(2020, 1, 2, 3, 4, 5, DateTimeKind.Utc));
        using var after = await GetAsync(session);

        Assert.Equal(before.Headers.ETag, after.Headers.ETag);
    }

    [Fact]
    public async Task Version_that_is_no_longer_current_is_refused()
    {
        await using var session = await TestSession.StartAsync(content: "# 前の内容");
        using var before = await GetAsync(session);

        // 保存の途中で、空になっている。
        session.Write("a.md", "");
        using var whileEmpty = await GetAsync(session, before.Headers.ETag);
        Assert.Equal(HttpStatusCode.PreconditionFailed, whileEmpty.StatusCode);

        // 保存の途中で、なくなっている。
        File.Delete(session.PathOf("a.md"));
        using var whileMissing = await GetAsync(session, before.Headers.ETag);
        Assert.Equal(HttpStatusCode.PreconditionFailed, whileMissing.StatusCode);
    }

    /// <summary>
    /// 送り終えるまでファイルを開いていると、Windowsでは、その間に置き換えるエディターの保存が失敗する。
    /// 途中で応答を切ると、受け取る側が待ち続けることがある。
    /// </summary>
    [Fact]
    public async Task File_replaced_while_its_content_is_being_sent_does_not_affect_the_response()
    {
        var content = new string('a', 50_000_000);
        await using var session = await TestSession.StartAsync(content: content);
        using var current = await GetAsync(session);

        using var request = RequestFor(session, current.Headers.ETag);
        using var response = await session.Http.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, Cancellation);
        Styles["一時ファイルで置き換える"](session.PathOf("a.md"), "# 次の保存");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal(content, await response.Content.ReadAsStringAsync(Cancellation));
    }

    [Fact]
    public async Task Deleted_file_is_announced_and_so_is_its_return()
    {
        await using var session = await TestSession.StartAsync("docs/a.md", "# 0");
        using var page = await session.OpenPageAsync("a");
        await WaitForContentAsync(session, page, "# 0");

        File.Delete(session.PathOf("docs/a.md"));
        await WaitForVersionAsync(page, Unreadable);
        using var error = await GetAsync(session, new EntityTagHeaderValue(Unreadable));
        Assert.Equal(HttpStatusCode.NotFound, error.StatusCode);
        Assert.Equal(Unreadable, error.Headers.ETag!.Tag);

        Directory.Delete(session.PathOf("docs"));
        session.Write("docs/a.md", "# 1");
        await WaitForContentAsync(session, page, "# 1");
        session.Write("docs/a.md", "# 2");
        await WaitForContentAsync(session, page, "# 2");
    }

    /// <summary>書き込まずに閉じると、変更の通知は届かない。</summary>
    [Fact]
    public async Task File_is_announced_after_another_program_stops_locking_it()
    {
        await using var session = await TestSession.StartAsync(content: "# 0");
        await using var locking = new FileStream(session.PathOf("a.md"), FileMode.Open, FileAccess.Read, FileShare.None);
        using var page = await session.OpenPageAsync("a");
        await WaitForVersionAsync(page, Unreadable);

        await locking.DisposeAsync();
        await WaitForContentAsync(session, page, "# 0");
    }

    [Fact]
    [UnsupportedOSPlatform("windows")]
    public async Task File_that_becomes_readable_again_is_announced()
    {
        Assert.SkipWhen(OperatingSystem.IsWindows() || Environment.IsPrivilegedProcess, "読む権限を、ファイルのモードで外せない");
        await using var session = await TestSession.StartAsync(content: "# 0");
        using var page = await session.OpenPageAsync("a");
        await WaitForContentAsync(session, page, "# 0");

        File.SetUnixFileMode(session.PathOf("a.md"), UnixFileMode.None);
        await WaitForVersionAsync(page, Unreadable);

        File.SetUnixFileMode(session.PathOf("a.md"), UnixFileMode.UserRead | UnixFileMode.UserWrite);
        await WaitForContentAsync(session, page, "# 0");
    }

    /// <summary>Linuxでは、一覧を読めないフォルダーは見張れない。</summary>
    [Fact]
    [UnsupportedOSPlatform("windows")]
    public async Task Saves_in_a_folder_that_cannot_be_listed_are_announced_once()
    {
        Assert.SkipWhen(OperatingSystem.IsWindows(), "フォルダーを読む権限を、モードで外せない");
        await using var session = await TestSession.StartAsync("docs/a.md", "# 0");
        File.SetUnixFileMode(session.PathOf("docs"), UnixFileMode.UserWrite | UnixFileMode.UserExecute);
        try
        {
            using var page = await session.OpenPageAsync("a");
            await WaitForContentAsync(session, page, "# 0");
            var next = ReceiveVersionAsync(page);
            await Task.Delay(1_000, Cancellation);
            Assert.False(next.IsCompleted);

            session.Write("docs/a.md", "# 1");
            Assert.NotEqual(Unreadable, await next);
        }
        finally
        {
            File.SetUnixFileMode(session.PathOf("docs"), UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.UserExecute);
        }
    }

    [Fact]
    public async Task Saves_are_noticed_after_the_folder_was_renamed_and_made_again()
    {
        Assert.SkipWhen(OperatingSystem.IsWindows(), "Windowsの通知は、名前を変えた後のフォルダーを追い続ける");
        await using var session = await TestSession.StartAsync("docs/a.md", "# 0");
        using var page = await session.OpenPageAsync("a");
        await WaitForContentAsync(session, page, "# 0");

        Directory.Move(session.PathOf("docs"), session.PathOf("前のdocs"));
        session.Write("docs/a.md", "# 1");
        await WaitForContentAsync(session, page, "# 1");

        session.Write("docs/a.md", "# 2");
        await WaitForContentAsync(session, page, "# 2");
    }

    [Fact]
    public async Task Saves_are_noticed_after_the_folder_was_replaced_at_once()
    {
        await using var session = await TestSession.StartAsync("docs/a.md", "# 0");
        using var page = await session.OpenPageAsync("a");
        await WaitForContentAsync(session, page, "# 0");

        // ファイルがない間に、確かめる機会はない。
        Directory.Delete(session.PathOf("docs"), recursive: true);
        session.Write("docs/a.md", "# 1");
        await WaitForContentAsync(session, page, "# 1");

        session.Write("docs/a.md", "# 2");
        await WaitForContentAsync(session, page, "# 2");
    }

    [Fact]
    public async Task Saving_the_target_of_a_symbolic_link_is_announced()
    {
        Assert.SkipWhen(OperatingSystem.IsWindows(), "Windowsでは、シンボリックリンクを作る権限がないことがある");
        await using var session = await TestSession.StartAsync("docs/a.md", "# 0", openAs: path =>
        {
            var links = Directory.CreateDirectory(Path.Combine(Path.GetDirectoryName(path)!, "../links"));
            return File.CreateSymbolicLink(Path.Combine(links.FullName, "a.md"), path).FullName;
        });
        using var page = await session.OpenPageAsync("a");
        await WaitForContentAsync(session, page, "# 0");

        session.Write("docs/a.md", "# 1");
        await WaitForContentAsync(session, page, "# 1");

        File.Delete(session.PathOf("links/a.md"));
        File.CreateSymbolicLink(session.PathOf("links/a.md"), session.Write("other/b.md", "# 別のリンク先"));
        await WaitForContentAsync(session, page, "# 別のリンク先");
        session.Write("other/b.md", "# 別のリンク先の保存");
        await WaitForContentAsync(session, page, "# 別のリンク先の保存");
    }

    /// <summary>Windowsは、ファイルを開くときに、名前の末尾の「.」を取り除く。</summary>
    [Fact]
    public async Task Saves_are_noticed_through_a_path_that_windows_normalizes()
    {
        Assert.SkipUnless(OperatingSystem.IsWindows(), "ほかのOSでは、別のファイルになる");
        await using var session = await TestSession.StartAsync(content: "# 0", openAs: path => path + ".");
        using var page = await session.OpenPageAsync("a");
        await WaitForContentAsync(session, page, "# 0");

        session.Write("a.md", "# 1");

        await WaitForContentAsync(session, page, "# 1");
    }

    [Fact]
    public async Task Draft_is_announced_until_its_file_is_saved()
    {
        await using var session = await TestSession.StartAsync(
            openAs: path =>
            {
                Directory.Delete(Path.GetDirectoryName(path)!, recursive: true);
                return path;
            },
            documentName: "new/a.md",
            draft: new Draft("# 下書き"u8.ToArray(), DateTime.MinValue));
        using var page = await session.OpenPageAsync("a");
        await WaitForContentAsync(session, page, "# 下書き");

        session.Write("new/a.md", "# 保存した内容");
        await WaitForContentAsync(session, page, "# 保存した内容");
    }

    /// <summary>Windowsでは、消した直後のファイルが、しばらく「ない」ではなく「開けない」になることがある。</summary>
    [Fact]
    [UnsupportedOSPlatform("windows")]
    public async Task Draft_is_announced_once_its_unreadable_file_is_gone()
    {
        Assert.SkipWhen(OperatingSystem.IsWindows() || Environment.IsPrivilegedProcess, "フォルダーを読む権限を、モードで外せない");
        await using var session = await TestSession.StartAsync(
            openAs: path =>
            {
                File.Delete(path);
                File.SetUnixFileMode(Path.GetDirectoryName(path)!, UnixFileMode.None);
                return path;
            },
            documentName: "new/a.md",
            draft: new Draft("# 下書き"u8.ToArray(), DateTime.MinValue));
        using var page = await session.OpenPageAsync("a");
        await WaitForVersionAsync(page, Unreadable);

        Directory.Delete(session.PathOf("new"));
        await WaitForContentAsync(session, page, "# 下書き");
    }

    private static HttpRequestMessage RequestFor(TestSession session, EntityTagHeaderValue? version)
    {
        var request = new HttpRequestMessage(HttpMethod.Get, session.Server.Url.Replace("/view/", "/doc/", StringComparison.Ordinal));
        if (version is not null)
        {
            request.Headers.IfMatch.Add(version);
        }

        return request;
    }

    private static async Task<HttpResponseMessage> GetAsync(TestSession session, EntityTagHeaderValue? version = null)
    {
        using var request = RequestFor(session, version);
        return await session.Http.SendAsync(request, Cancellation);
    }

    /// <summary>この内容の版が知らされ、その版を指定して、この内容を受け取れるまで待つ。</summary>
    private static async Task WaitForContentAsync(TestSession session, WebSocket page, string expected)
    {
        while (true)
        {
            using var response = await GetAsync(session, new EntityTagHeaderValue(await ReceiveVersionAsync(page)));
            if (response.StatusCode == HttpStatusCode.OK && await response.Content.ReadAsStringAsync(Cancellation) == expected)
            {
                return;
            }
        }
    }

    private static async Task WaitForVersionAsync(WebSocket page, string expected)
    {
        while (await ReceiveVersionAsync(page) != expected)
        {
        }
    }

    private static async Task<string> ReceiveVersionAsync(WebSocket page)
    {
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(Cancellation);
        timeout.CancelAfter(TimeSpan.FromSeconds(10));
        var buffer = new byte[64];
        var received = await page.ReceiveAsync(buffer, timeout.Token);
        return Encoding.ASCII.GetString(buffer, 0, received.Count);
    }
}
