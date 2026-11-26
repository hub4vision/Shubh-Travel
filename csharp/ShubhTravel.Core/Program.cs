using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using ShubhTravel.Core;

// Long-running worker: Node spawns this once and sends one JSON request per line on stdin;
// we reply with one JSON line per request on stdout. Keeps the compiled business rules in-process.
// Request:  {"id":1,"fn":"calculateFare","rc":{...},"p":{...}}
// Response: {"id":1,"ok":true,"result":{...}}  or  {"id":1,"ok":false,"error":"..."}
var stdout = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false)) { AutoFlush = false };
Console.InputEncoding = Encoding.UTF8;
var stdin = new StreamReader(Console.OpenStandardInput(), Encoding.UTF8);

string? line;
while ((line = stdin.ReadLine()) != null)
{
    if (line.Length == 0) continue;
    JsonNode? req = null;
    try { req = JsonNode.Parse(line); } catch { }
    var id = req?["id"];
    try
    {
        var fn = req?["fn"]?.GetValue<string>() ?? "";
        var rc = req?["rc"];
        var p = req?["p"];
        JsonNode? result = fn switch
        {
            "ping" => JsonValue.Create("pong"),
            "calculateFare" => Fare.CalculateFare(rc!, p!),
            "rentalExtras" => Fare.RentalExtras(rc!, p!),
            "validateId" => IdResult(Validate.ValidateId(p?["type"]?.GetValue<string>() ?? "", p?["value"]?.ToString())),
            "maskId" => JsonValue.Create(Validate.MaskId(p?["type"]?.GetValue<string>() ?? "", p?["value"]?.ToString())),
            "normPhone" => JsonValue.Create(Validate.NormPhone(p?["value"]?.ToString())),
            "validPhone" => JsonValue.Create(Validate.ValidPhone(p?["value"]?.ToString())),
            "validEmail" => JsonValue.Create(Validate.ValidEmail(p?["value"]?.ToString())),
            "normVehicle" => JsonValue.Create(Validate.NormVehicle(p?["value"]?.ToString())),
            _ => throw new Exception("Unknown function: " + fn),
        };
        Write(new JsonObject { ["id"] = id?.DeepClone(), ["ok"] = true, ["result"] = result });
    }
    catch (Exception e)
    {
        Write(new JsonObject { ["id"] = id?.DeepClone(), ["ok"] = false, ["error"] = e.Message });
    }
}

JsonObject IdResult((bool ok, string normalized, string? error) r)
{
    var o = new JsonObject { ["ok"] = r.ok, ["normalized"] = r.normalized };
    if (r.error != null) o["error"] = r.error;
    return o;
}

void Write(JsonNode o)
{
    // Default serializer escapes non-ASCII (₹, –) as \uXXXX; Node's JSON.parse decodes it identically.
    stdout.Write(o.ToJsonString());
    stdout.Write('\n');
    stdout.Flush();
}
