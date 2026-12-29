using System.IO.Compression;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Text;
using System.Text.RegularExpressions;

namespace Tmv.Tests;

public partial class HttpTests
{
    private const string WrongToken = "00000000000000000000000000000000";

    private static CancellationToken Cancellation => TestContext.Current.CancellationToken;

    [Theory]
    [InlineData("127.0.0.1", HttpStatusCode.OK)]
    [InlineData("localhost:9999", HttpStatusCode.OK)]
    [InlineData("LOCALHOST", HttpStatusCode.OK)]
    [InlineData("[::1]:8080", HttpStatusCode.OK)]
    [InlineData("evil.example", HttpStatusCode.Forbidden)]
    [InlineData("127.0.0.1.evil.example", HttpStatusCode.Forbidden)]
    [InlineData("localhost.evil.example", HttpStatusCode.Forbidden)]
    [InlineData("192.168.0.1", HttpStatusCode.Forbidden)]
    [InlineData("0.0.0.0", HttpStatusCode.Forbidden)]
    public async Task Accepts_only_loopback_host_names(string host, HttpStatusCode expected)
    {
        await using var session = await TestSession.StartAsync();
        using var request = new HttpRequestMessage(HttpMethod.Get, session.Server.Url);
        request.Headers.Host = host;

        using var response = await session.Http.SendAsync(request, Cancellation);

        Assert.Equal(expected, response.StatusCode);
    }

    [Fact]
    public async Task Listens_only_on_the_loopback_address()
    {
        var address = NetworkInterface.GetAllNetworkInterfaces()
            .Where(i => i.OperationalStatus == OperationalStatus.Up)
            .SelectMany(i => i.GetIPProperties().UnicastAddresses)
            .Select(a => a.Address)
            .FirstOrDefault(a => a.AddressFamily == AddressFamily.InterNetwork && !IPAddress.IsLoopback(a));
        Assert.SkipWhen(address is null, "ループバック以外のアドレスがない");
        await using var session = await TestSession.StartAsync();
        using var client = new TcpClient();

        await Assert.ThrowsAsync<SocketException>(
            () => client.ConnectAsync(address, new Uri(session.Server.Url).Port, Cancellation).AsTask());
    }

    [Theory]
    [InlineData("GET", "view/a.md")]
    [InlineData("GET", "doc/a.md")]
    [InlineData("GET", "file/a.md")]
    [InlineData("GET", "assets/index.js")]
    [InlineData("GET", "presence?id=a")]
    [InlineData("POST", "leave?id=a")]
    public async Task Rejects_requests_without_the_token(string method, string route)
    {
        await using var session = await TestSession.StartAsync();
        foreach (var url in new[] { $"/{WrongToken}/{route}", $"/{route}" })
        {
            using var request = new HttpRequestMessage(new HttpMethod(method), new Uri(new Uri(session.Root), url));
            using var response = await session.Http.SendAsync(request, Cancellation);
            Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        }
    }

    [Fact]
    public async Task Launch_url_redirects_to_the_document_only_once()
    {
        await using var session = await TestSession.StartAsync();
        var token = new Uri(session.Root).AbsolutePath.Trim('/');
        Assert.DoesNotContain(token, session.Server.LaunchUrl, StringComparison.Ordinal);

        using var first = await session.Http.GetAsync(new Uri(session.Server.LaunchUrl), Cancellation);
        Assert.Equal(HttpStatusCode.Redirect, first.StatusCode);
        Assert.Equal(session.Server.Url, new Uri(new Uri(session.Server.LaunchUrl), first.Headers.Location!).AbsoluteUri);

        using var second = await session.Http.GetAsync(new Uri(session.Server.LaunchUrl), Cancellation);
        Assert.Equal(HttpStatusCode.NotFound, second.StatusCode);
    }

    [Fact]
    public async Task Launch_url_survives_a_request_with_a_foreign_host()
    {
        await using var session = await TestSession.StartAsync();
        using var foreign = new HttpRequestMessage(HttpMethod.Get, session.Server.LaunchUrl);
        foreign.Headers.Host = "evil.example";
        using var rejected = await session.Http.SendAsync(foreign, Cancellation);
        Assert.Equal(HttpStatusCode.Forbidden, rejected.StatusCode);

        using var accepted = await session.Http.GetAsync(new Uri(session.Server.LaunchUrl), Cancellation);
        Assert.Equal(HttpStatusCode.Redirect, accepted.StatusCode);
    }

    [Fact]
    public async Task Page_loads_its_script_and_forbids_everything_else()
    {
        await using var session = await TestSession.StartAsync();
        using var response = await session.Http.GetAsync(new Uri(session.Server.Url), Cancellation);
        var html = await response.Content.ReadAsStringAsync(Cancellation);

        var csp = Assert.Single(response.Headers.GetValues("Content-Security-Policy"));
        Assert.Contains("default-src 'none'", csp, StringComparison.Ordinal);
        Assert.Contains("script-src 'self';", csp, StringComparison.Ordinal);
        Assert.DoesNotContain("unsafe-eval", csp, StringComparison.Ordinal);
        AssertCommonHeaders(response);
        Assert.True(response.Headers.CacheControl!.NoStore);

        var script = ScriptSource().Match(html).Groups[1].Value;
        using var asset = await session.Http.GetAsync(new Uri(new Uri(session.Server.Url), script), Cancellation);
        Assert.Equal(HttpStatusCode.OK, asset.StatusCode);
        Assert.Equal("text/javascript", asset.Content.Headers.ContentType!.MediaType);
        Assert.Equal("gzip", Assert.Single(asset.Content.Headers.ContentEncoding));
        AssertCommonHeaders(asset);
        await using var gzip = new GZipStream(await asset.Content.ReadAsStreamAsync(Cancellation), CompressionMode.Decompress);
        using var reader = new StreamReader(gzip);
        Assert.NotEmpty(await reader.ReadToEndAsync(Cancellation));
    }

    [Fact]
    public async Task Page_is_served_even_when_the_document_is_missing()
    {
        await using var session = await TestSession.StartAsync();

        using var page = await session.GetAsync("view", session.PathOf("ない.md"));
        using var document = await session.GetAsync("doc", session.PathOf("ない.md"));

        Assert.Equal(HttpStatusCode.OK, page.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, document.StatusCode);
        Assert.Contains("ファイルが見つかりません", await document.Content.ReadAsStringAsync(Cancellation), StringComparison.Ordinal);
    }

    [Fact]
    public async Task Folder_is_reported_as_a_folder()
    {
        await using var session = await TestSession.StartAsync();

        using var response = await session.GetAsync("file", session.PathOf(""));

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        Assert.Contains("フォルダーは表示できません", await response.Content.ReadAsStringAsync(Cancellation), StringComparison.Ordinal);
    }

    public static TheoryData<string, byte[]> Encodings => new()
    {
        { "utf-8", new UTF8Encoding(false).GetBytes("# 見出し\n") },
        { "utf-8 bom", [.. Encoding.UTF8.Preamble, .. Encoding.UTF8.GetBytes("# 見出し\n")] },
        { "utf-16le bom", [.. Encoding.Unicode.Preamble, .. Encoding.Unicode.GetBytes("# 見出し\n")] },
        { "utf-16be bom", [.. Encoding.BigEndianUnicode.Preamble, .. Encoding.BigEndianUnicode.GetBytes("# 見出し\n")] },
    };

    [Theory]
    [MemberData(nameof(Encodings))]
    public async Task Document_is_returned_as_utf8_without_bom(string name, byte[] content)
    {
        await using var session = await TestSession.StartAsync();
        var path = session.Write($"{name}.md", content);

        using var response = await session.GetAsync("doc", path);

        Assert.Equal("text/plain; charset=utf-8", response.Content.Headers.ContentType!.ToString());
        Assert.Equal(Encoding.UTF8.GetBytes("# 見出し\n"), await response.Content.ReadAsByteArrayAsync(Cancellation));
        AssertCommonHeaders(response);
    }

    [Fact]
    public async Task Empty_document_is_returned_as_empty()
    {
        await using var session = await TestSession.StartAsync(content: "");

        using var response = await session.GetAsync("doc", session.PathOf("a.md"));

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Empty(await response.Content.ReadAsByteArrayAsync(Cancellation));
    }

    public static TheoryData<string> DocumentNames
    {
        get
        {
            var names = new TheoryData<string>("空 白.md", "日本語/資料.md", "100%.md", "a%20b.md", "%2F.md", "a#b.md", "a+b&c=d;e.md", "[x] (y).md");
            if (!OperatingSystem.IsWindows())
            {
                names.AddRange("a?b.md", "a:b.md", "back\\slash.md", "quo\"te.md");
            }

            return names;
        }
    }

    [Theory]
    [MemberData(nameof(DocumentNames))]
    public async Task File_name_survives_the_round_trip_through_the_url(string name)
    {
        await using var session = await TestSession.StartAsync(name, $"content of {name}");

        using var response = await session.Http.GetAsync(
            new Uri(session.Server.Url.Replace("/view/", "/doc/", StringComparison.Ordinal)), Cancellation);

        Assert.Equal($"content of {name}", await response.Content.ReadAsStringAsync(Cancellation));
    }

    [Fact]
    public async Task Relative_link_resolves_to_the_neighbouring_file()
    {
        await using var session = await TestSession.StartAsync("docs/a.md");
        session.Write("画像/図 1.txt", "neighbour");

        var document = new Uri(session.Server.Url.Replace("/view/", "/file/", StringComparison.Ordinal));
        using var response = await session.Http.GetAsync(new Uri(document, "../画像/図 1.txt"), Cancellation);

        Assert.Equal("neighbour", await response.Content.ReadAsStringAsync(Cancellation));
    }

    [Fact]
    public async Task Unc_path_survives_the_round_trip_through_the_url()
    {
        Assert.SkipUnless(OperatingSystem.IsWindows(), "UNCパスはWindowsだけにある");
        await using var session = await TestSession.StartAsync();
        var path = session.PathOf("a.md");
        var unc = $@"\\localhost\{path[0]}$\{path[3..]}";
        Assert.SkipUnless(File.Exists(unc), "管理共有を使えない");

        using var response = await session.GetAsync("doc", unc);

        Assert.Equal("# 見出し", await response.Content.ReadAsStringAsync(Cancellation));
    }

    [Theory]
    [InlineData("a.js", "text/plain; charset=utf-8")]
    [InlineData("a.mjs", "text/plain; charset=utf-8")]
    [InlineData("a.cs", "text/plain; charset=utf-8")]
    [InlineData("a.json", "text/plain; charset=utf-8")]
    [InlineData("LICENSE", "text/plain; charset=utf-8")]
    [InlineData("a.css", "text/css")]
    [InlineData("a.png", "image/png")]
    [InlineData("a.JPG", "image/jpeg")]
    [InlineData("a.pdf", "application/pdf")]
    public async Task File_has_the_type_the_browser_needs_to_show_it(string name, string contentType)
    {
        await using var session = await TestSession.StartAsync();

        using var response = await session.GetAsync("file", session.Write(name, "alert(1)"));

        Assert.Equal(contentType, response.Content.Headers.ContentType!.ToString());
        Assert.False(response.Headers.Contains("Content-Security-Policy"));
        AssertCommonHeaders(response);
        Assert.Equal("alert(1)", await response.Content.ReadAsStringAsync(Cancellation));
    }

    [Theory]
    [InlineData("a.unknown")]
    [InlineData("a.js")]
    public async Task Binary_file_of_unknown_type_is_opaque(string name)
    {
        await using var session = await TestSession.StartAsync();
        byte[] content = [1, 2, 0, 3];

        using var response = await session.GetAsync("file", session.Write(name, content));

        Assert.Equal("application/octet-stream", response.Content.Headers.ContentType!.ToString());
        Assert.Equal(content, await response.Content.ReadAsByteArrayAsync(Cancellation));
    }

    [Theory]
    [InlineData("a.html", "text/html")]
    [InlineData("a.HTM", "text/html")]
    [InlineData("a.xhtml", "application/xhtml+xml")]
    [InlineData("a.svg", "image/svg+xml")]
    [InlineData("a.xml", "text/xml")]
    [InlineData("a.xsl", "text/xml")]
    public async Task Active_file_is_served_without_script(string name, string contentType)
    {
        await using var session = await TestSession.StartAsync();

        using var response = await session.GetAsync("file", session.Write(name, "<p>hello</p>"));

        Assert.Equal(contentType, response.Content.Headers.ContentType!.ToString());
        var directives = Assert.Single(response.Headers.GetValues("Content-Security-Policy"))
            .Split(';', StringSplitOptions.TrimEntries);
        Assert.Contains("sandbox", directives);
        Assert.Contains("script-src 'none'", directives);
    }

    [Fact]
    public async Task File_can_be_read_in_ranges()
    {
        await using var session = await TestSession.StartAsync();
        var url = new Uri($"{session.Root}/file/{FileUrl.FromPath(session.Write("a.mp4", "0123456789"))}");
        using var request = new HttpRequestMessage(HttpMethod.Get, url);
        request.Headers.Range = new(2, 4);

        using var response = await session.Http.SendAsync(request, Cancellation);

        Assert.Equal(HttpStatusCode.PartialContent, response.StatusCode);
        Assert.Equal("234", await response.Content.ReadAsStringAsync(Cancellation));
    }

    private static void AssertCommonHeaders(HttpResponseMessage response)
    {
        Assert.Equal("no-referrer", Assert.Single(response.Headers.GetValues("Referrer-Policy")));
        Assert.Equal("nosniff", Assert.Single(response.Headers.GetValues("X-Content-Type-Options")));
    }

    [GeneratedRegex("""<script[^>]* src="([^"]+)">""")]
    private static partial Regex ScriptSource();
}
