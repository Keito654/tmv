using System.Net;

namespace Tmv.Tests;

/// <summary>標準入力で受け取った内容は、元のファイルが保存されるまで、ファイルの代わりに表示する。</summary>
public class DraftTests
{
    /// <summary>標準入力を読む前の、元のファイルの更新日時。</summary>
    private static readonly DateTime Before = new(2026, 1, 2, 3, 4, 5, DateTimeKind.Utc);

    private static CancellationToken Cancellation => TestContext.Current.CancellationToken;

    [Fact]
    public async Task Draft_is_shown_until_the_file_is_saved()
    {
        await using var session = await StartAsync(Before);

        Assert.Equal("# 下書き", await ReadAsync(session));
        Assert.Equal("# 下書き", await ReadAsync(session));

        Save(session, "# 保存した内容", Before.AddTicks(10));
        Assert.Equal("# 保存した内容", await ReadAsync(session));
    }

    [Fact]
    public async Task File_restored_with_an_older_time_is_shown()
    {
        await using var session = await StartAsync(Before);

        Save(session, "# 古い版", Before.AddYears(-1));

        Assert.Equal("# 古い版", await ReadAsync(session));
    }

    [Fact]
    public async Task Draft_never_comes_back_after_the_file_was_shown()
    {
        await using var session = await StartAsync(Before);
        Save(session, "# 保存した内容", Before.AddSeconds(1));
        Assert.Equal("# 保存した内容", await ReadAsync(session));

        Save(session, "# 元の日時に戻した内容", Before);
        Assert.Equal("# 元の日時に戻した内容", await ReadAsync(session));

        File.Delete(session.PathOf("a.md"));
        using var response = await session.GetAsync("doc", session.PathOf("a.md"));
        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    [Fact]
    public async Task Draft_survives_the_deletion_of_the_unsaved_file()
    {
        await using var session = await StartAsync(Before);

        File.Delete(session.PathOf("a.md"));
        Assert.Equal("# 下書き", await ReadAsync(session));

        Save(session, "# 保存した内容", Before.AddSeconds(1));
        Assert.Equal("# 保存した内容", await ReadAsync(session));
    }

    [Fact]
    public async Task Path_that_cannot_be_opened_is_reported_instead_of_showing_the_draft()
    {
        await using var session = await StartAsync(Before);
        var path = session.PathOf("a.md");

        File.Delete(path);
        Directory.CreateDirectory(path);
        using var response = await session.GetAsync("doc", path);
        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        Assert.Contains("フォルダーは表示できません", await response.Content.ReadAsStringAsync(Cancellation), StringComparison.Ordinal);

        Directory.Delete(path);
        Assert.Equal("# 下書き", await ReadAsync(session));
    }

    [Fact]
    public async Task New_file_is_shown_once_it_is_created()
    {
        await using var session = await StartAsync(fileSavedAt: DateTime.MinValue);
        File.Delete(session.PathOf("a.md"));
        Assert.Equal("# 下書き", await ReadAsync(session));

        Save(session, "# 保存した内容", Before);
        Assert.Equal("# 保存した内容", await ReadAsync(session));
    }

    [Fact]
    public async Task Draft_without_a_file_is_always_shown()
    {
        await using var session = await StartAsync(fileSavedAt: null);
        Assert.Equal("# 下書き", await ReadAsync(session));

        Save(session, "# 同じ名前の別のファイル", Before.AddSeconds(1));
        Assert.Equal("# 下書き", await ReadAsync(session));
    }

    [Fact]
    public async Task Saving_the_target_of_a_symbolic_link_is_noticed()
    {
        Assert.SkipWhen(OperatingSystem.IsWindows(), "Windowsでは、シンボリックリンクを作る権限がないことがある");
        await using var session = await StartAsync(Before, openAs: path => File.CreateSymbolicLink(path + ".link", path).FullName);
        Assert.Equal("# 下書き", await ReadAsync(session));

        Save(session, "# 保存した内容", Before.AddSeconds(1));
        Assert.Equal("# 保存した内容", await ReadAsync(session));
    }

    [Theory]
    [MemberData(nameof(HttpTests.Encodings), MemberType = typeof(HttpTests))]
    public async Task Draft_is_returned_as_utf8_without_bom(string name, byte[] content)
    {
        await using var session = await TestSession.StartAsync($"{name}.md", draft: new Draft(content, null));

        using var response = await session.GetAsync("doc", session.PathOf($"{name}.md"));

        Assert.Equal("text/plain; charset=utf-8", response.Content.Headers.ContentType!.ToString());
        Assert.Equal("# 見出し\n"u8.ToArray(), await response.Content.ReadAsByteArrayAsync(Cancellation));
    }

    [Fact]
    public async Task Only_the_document_itself_is_replaced_by_the_draft()
    {
        await using var session = await StartAsync(Before);

        using var other = await session.GetAsync("doc", session.Write("b.md", "# 別の文書"));
        using var file = await session.GetAsync("file", session.PathOf("a.md"));

        Assert.Equal("# 別の文書", await other.Content.ReadAsStringAsync(Cancellation));
        Assert.Equal("# 元の内容", await file.Content.ReadAsStringAsync(Cancellation));
        Assert.Equal("# 下書き", await ReadAsync(session));
    }

    private static async Task<TestSession> StartAsync(DateTime? fileSavedAt, Func<string, string>? openAs = null)
    {
        var session = await TestSession.StartAsync(openAs: openAs, draft: new Draft("# 下書き"u8.ToArray(), fileSavedAt));
        Save(session, "# 元の内容", Before);
        return session;
    }

    private static void Save(TestSession session, string content, DateTime savedAt) =>
        File.SetLastWriteTimeUtc(session.Write("a.md", content), savedAt);

    /// <summary>画面と同じ要求で、文書の内容を読む。</summary>
    private static Task<string> ReadAsync(TestSession session) =>
        session.Http.GetStringAsync(
            new Uri(session.Server.Url.Replace("/view/", "/doc/", StringComparison.Ordinal)), Cancellation);
}
