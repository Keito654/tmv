namespace Tmv;

/// <summary>開いているページの有無から、セッションを終える時を決める。</summary>
internal sealed class SessionLifetime : IDisposable
{
    /// <summary>ページが離れると知らせてきた後、再接続を待つ時間。</summary>
    public static readonly TimeSpan LeaveGrace = TimeSpan.FromSeconds(5);

    /// <summary>知らせなしに接続が切れた後と、起動後に、接続を待つ時間。</summary>
    public static readonly TimeSpan SilentGrace = TimeSpan.FromHours(1);

    private readonly Lock gate = new();
    private readonly HashSet<string> connected = [];
    private readonly HashSet<string> leftBeforeConnecting = [];
    private readonly ITimer deadline;
    private readonly TaskCompletionSource ended = new(TaskCreationOptions.RunContinuationsAsynchronously);

    public SessionLifetime(TimeProvider time)
    {
        deadline = time.CreateTimer(_ => OnDeadline(), null, SilentGrace, Timeout.InfiniteTimeSpan);
    }

    public Task Ended => ended.Task;

    public void Connect(string id)
    {
        lock (gate)
        {
            if (leftBeforeConnecting.Remove(id))
            {
                return;
            }

            connected.Add(id);
            deadline.Change(Timeout.InfiniteTimeSpan, Timeout.InfiniteTimeSpan);
        }
    }

    public void Leave(string id)
    {
        lock (gate)
        {
            if (!connected.Remove(id))
            {
                leftBeforeConnecting.Add(id);
            }

            EndAfter(LeaveGrace);
        }
    }

    public void Disconnect(string id)
    {
        lock (gate)
        {
            if (connected.Remove(id))
            {
                EndAfter(SilentGrace);
            }
        }
    }

    /// <summary>ページの有無によらず、すぐに終える。</summary>
    public void End() => ended.TrySetResult();

    public void Dispose() => deadline.Dispose();

    private void EndAfter(TimeSpan grace)
    {
        if (connected.Count == 0)
        {
            deadline.Change(grace, Timeout.InfiniteTimeSpan);
        }
    }

    private void OnDeadline()
    {
        lock (gate)
        {
            // タイマーの発火と再接続が重なったときは、再接続を優先する。
            if (connected.Count == 0)
            {
                End();
            }
        }
    }
}
