namespace Tmv.Tests;

public class LifetimeTests
{
    private static readonly TimeSpan Tick = TimeSpan.FromMilliseconds(1);
    private static readonly TimeSpan LeaveGrace = TimeSpan.FromSeconds(5);
    private static readonly TimeSpan SilentGrace = TimeSpan.FromHours(1);

    [Fact]
    public async Task Ends_five_seconds_after_the_page_leaves_and_then_disconnects()
    {
        await using var session = await TestSession.StartAsync();
        using var page = await session.OpenPageAsync("a");

        await session.SendLeaveAsync("a");
        session.Time.Advance(LeaveGrace - Tick);
        await TestSession.ClosePageAsync(page);

        Assert.False(session.Server.Ended.IsCompleted);
        session.Time.Advance(Tick);
        Assert.True(session.Server.Ended.IsCompleted);
    }

    [Fact]
    public async Task Ends_five_seconds_after_the_page_disconnects_and_then_leaves()
    {
        await using var session = await TestSession.StartAsync();
        using var page = await session.OpenPageAsync("a");

        await TestSession.ClosePageAsync(page);
        await session.SendLeaveAsync("a");

        await AssertEndsAfterAsync(session, LeaveGrace);
    }

    [Fact]
    public async Task Ends_five_seconds_after_leaving_when_the_connection_arrives_late()
    {
        await using var session = await TestSession.StartAsync();

        await session.SendLeaveAsync("a");
        using var page = await session.OpenPageAsync("a");

        await AssertEndsAfterAsync(session, LeaveGrace);
    }

    [Fact]
    public async Task Stays_when_a_page_reconnects_within_five_seconds()
    {
        await using var session = await TestSession.StartAsync();
        using var before = await session.OpenPageAsync("before-reload");
        await session.SendLeaveAsync("before-reload");
        await TestSession.ClosePageAsync(before);

        session.Time.Advance(LeaveGrace - Tick);
        using var after = await session.OpenPageAsync("after-reload");
        session.Time.Advance(SilentGrace * 2);

        Assert.False(session.Server.Ended.IsCompleted);
    }

    [Fact]
    public async Task Stays_while_another_page_is_open()
    {
        await using var session = await TestSession.StartAsync();
        using var first = await session.OpenPageAsync("first");
        using var second = await session.OpenPageAsync("second");

        await session.SendLeaveAsync("first");
        await TestSession.ClosePageAsync(first);
        session.Time.Advance(SilentGrace * 2);
        Assert.False(session.Server.Ended.IsCompleted);

        await session.SendLeaveAsync("second");
        await AssertEndsAfterAsync(session, LeaveGrace);
    }

    [Fact]
    public async Task Ends_an_hour_after_the_connection_drops_without_notice()
    {
        await using var session = await TestSession.StartAsync();
        using var page = await session.OpenPageAsync("a");

        page.Abort();
        await session.Time.WaitForDeadlineAsync(SilentGrace);

        await AssertEndsAfterAsync(session, SilentGrace);
    }

    [Fact]
    public async Task Stays_when_a_dropped_page_reconnects_within_an_hour()
    {
        await using var session = await TestSession.StartAsync();
        using var dropped = await session.OpenPageAsync("dropped");
        dropped.Abort();
        await session.Time.WaitForDeadlineAsync(SilentGrace);

        session.Time.Advance(SilentGrace - Tick);
        using var returned = await session.OpenPageAsync("returned");
        session.Time.Advance(SilentGrace * 2);

        Assert.False(session.Server.Ended.IsCompleted);
    }

    [Fact]
    public async Task Ends_an_hour_after_startup_when_no_page_ever_connects()
    {
        await using var session = await TestSession.StartAsync();

        await AssertEndsAfterAsync(session, SilentGrace);
    }

    [Fact]
    public async Task Ignores_a_leave_notice_with_a_wrong_token()
    {
        await using var session = await TestSession.StartAsync();
        using var response = await session.Http.PostAsync(
            new Uri(new Uri(session.Root), "/00000000000000000000000000000000/leave?id=a"),
            null,
            TestContext.Current.CancellationToken);

        Assert.Equal(System.Net.HttpStatusCode.NotFound, response.StatusCode);
        await AssertEndsAfterAsync(session, SilentGrace);
    }

    private static async Task AssertEndsAfterAsync(TestSession session, TimeSpan grace)
    {
        session.Time.Advance(grace - Tick);
        Assert.False(session.Server.Ended.IsCompleted, "期限より前に終わった");

        session.Time.Advance(Tick);
        await session.Server.Ended.WaitAsync(TimeSpan.FromSeconds(5), TestContext.Current.CancellationToken);
    }
}
