using Tmv;

await using var server = await SessionServer.StartAsync(Path.GetFullPath(args[0]), 0, TimeProvider.System);
Console.WriteLine(server.Url);
await server.Ended;
