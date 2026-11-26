using System.Globalization;
using System.Text.Json.Nodes;

namespace ShubhTravel.Core;

// Faithful C# port of server/fare.js – the Shubh-Travel fare engine (city, outstation, fixed routes,
// airport slabs, hourly rental, stops, night, luggage, GST split). The rate card (prices) is passed in
// from Node as JSON, so server/config.js stays the single source of the numbers; the RULES live here.
public static class Fare
{
    // JS Math.round / Math.round(n*100)/100 semantics (round half away from zero for the positive fares we deal with).
    static double JsRound(double x) => Math.Floor(x + 0.5);
    static double R2(double n) => JsRound(n * 100) / 100;

    static double Num(JsonNode? n, double def = 0)
    {
        if (n is null) return def;
        try { return n.GetValue<double>(); }
        catch { return double.TryParse(n.ToString(), NumberStyles.Any, CultureInfo.InvariantCulture, out var d) ? d : def; }
    }
    static double D(JsonNode? o, string k, double def = 0) => o is JsonObject j && j.TryGetPropertyValue(k, out var v) ? Num(v, def) : def;
    static string S(JsonNode? o, string k, string def = "") => o is JsonObject j && j.TryGetPropertyValue(k, out var v) && v is not null ? v.ToString() : def;
    static bool B(JsonNode? o, string k) => o is JsonObject j && j.TryGetPropertyValue(k, out var v) && v is not null && (v.ToString() == "True" || v.ToString() == "true" || (v.AsValue().TryGetValue<bool>(out var b) && b));
    static JsonArray Arr(JsonNode? o, string k) => o is JsonObject j && j.TryGetPropertyValue(k, out var v) && v is JsonArray a ? a : new JsonArray();
    static JsonObject? Obj(JsonNode? o, string k) => o is JsonObject j && j.TryGetPropertyValue(k, out var v) && v is JsonObject ob ? ob : null;

    // JS Number#toString: integers print without a decimal point, others shortest round-trippable.
    static string N(double d) => d == Math.Floor(d) && !double.IsInfinity(d) ? ((long)d).ToString(CultureInfo.InvariantCulture) : d.ToString(CultureInfo.InvariantCulture);

    static DateTimeOffset ParsePickup(JsonNode? p)
    {
        var s = S(p, "pickupAt");
        if (string.IsNullOrWhiteSpace(s)) return DateTimeOffset.Now;
        if (!DateTimeOffset.TryParse(s, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var dto)) throw new FareError("Invalid pickup date/time");
        return dto;
    }
    static bool IsNight(DateTimeOffset date, JsonNode rc)
    {
        int h = date.ToLocalTime().Hour, start = (int)D(rc, "nightStartHour"), end = (int)D(rc, "nightEndHour");
        return start > end ? (h >= start || h < end) : (h >= start && h < end);
    }
    static bool TouchesNight(DateTimeOffset start, double hours, JsonNode rc)
    {
        for (double t = 0; t <= hours * 60; t += 15) if (IsNight(start.AddMinutes(t), rc)) return true;
        return false;
    }

    sealed class Lines
    {
        public readonly JsonArray Items = new();
        public double Subtotal;
        public void Add(string label, double amount, string? note = null)
        {
            amount = R2(amount);
            if (amount == 0) return;
            var o = new JsonObject { ["label"] = label, ["amount"] = amount };
            if (note is not null) o["note"] = note;
            Items.Add(o);
            Subtotal += amount;
        }
    }

    static JsonArray StrArr(IEnumerable<string> xs) { var a = new JsonArray(); foreach (var s in xs) a.Add(s); return a; }

    static JsonObject Finish(JsonNode rc, JsonObject bas, Lines lines, List<string> warnings, List<string> notes)
    {
        double subtotal = R2(lines.Subtotal);
        bas["lines"] = lines.Items;
        if (B(rc, "pricesIncludeGst"))
        {
            double total = JsRound(subtotal);
            double gstPct = D(rc, "gstPct");
            double taxable = R2(total * 100 / (100 + gstPct));
            bas["gstIncluded"] = true; bas["linesTotal"] = subtotal; bas["subtotal"] = taxable;
            bas["gstPct"] = gstPct; bas["gst"] = R2(total - taxable); bas["roundOff"] = 0; bas["total"] = total;
        }
        else
        {
            double gstPct = D(rc, "gstPct");
            double gst = R2(subtotal * gstPct / 100);
            double total = JsRound(subtotal + gst);
            bas["subtotal"] = subtotal; bas["gstPct"] = gstPct; bas["gst"] = gst; bas["roundOff"] = R2(total - subtotal - gst); bas["total"] = total;
        }
        bas["warnings"] = StrArr(warnings); bas["notes"] = StrArr(notes);
        return bas;
    }

    static int LuggageCheck(JsonNode? p, JsonNode rc, List<string> warnings)
    {
        var lug = Obj(p, "luggage");
        double large = D(lug, "large"), medium = D(lug, "medium"), small = D(lug, "small");
        double allowLarge = D(Obj(rc, "luggage"), "large"), allowSmall = D(Obj(rc, "luggage"), "small");
        double extraBig = Math.Max(0, large + medium - allowLarge);
        double extraSmall = Math.Max(0, small - allowSmall);
        if (extraBig > 2) throw new FareError("Luggage exceeds boot + carrier capacity of a Dzire (max 4 large/medium bags)");
        int extraBags = (int)(extraBig + extraSmall);
        if (extraBags > 0) warnings.Add($"{extraBags} bag(s) above free allowance – roof carrier will be arranged");
        return extraBags;
    }

    static JsonObject? RentalPackage(JsonNode rc, string key)
    {
        foreach (var x in Arr(rc, "rentalPackages")) if (x is JsonObject o && S(o, "key") == key) return o;
        return null;
    }

    static JsonObject RentalFare(JsonNode rc, JsonNode p, string car)
    {
        var pkg = RentalPackage(rc, S(p, "rentalPackage")) ?? throw new FareError("Choose a rental package");
        double name_seats = D(rc, "seats");
        if (Num(p?["passengers"], 1) > name_seats) throw new FareError($"{S(rc, "name")} seats max {N(name_seats)} passengers");
        var pickup = ParsePickup(p);
        var warnings = new List<string>(); var lines = new Lines();
        int extraBags = LuggageCheck(p, rc, warnings);
        double pkgKm = D(pkg, "km"), pkgHours = D(pkg, "hours");
        lines.Add($"Rental package – {S(pkg, "label")}", D(pkg, "price"), $"car + driver, up to {N(pkgKm)} km and {N(pkgHours)} hours");
        if (TouchesNight(pickup, pkgHours, rc)) lines.Add("Driver night allowance", D(rc, "rentalNightAllowance"), $"rental runs into {N(D(rc, "nightStartHour"))}:00–0{N(D(rc, "nightEndHour"))}:00");
        if (B(p, "airport")) lines.Add("Airport entry / parking", D(rc, "airportCharge"));
        if (extraBags > 0) lines.Add("Extra luggage", extraBags * D(rc, "extraLuggagePerBag"), $"{extraBags} bag(s) × ₹{N(D(rc, "extraLuggagePerBag"))}");
        var bas = new JsonObject
        {
            ["car"] = car, ["carName"] = S(rc, "name"), ["tripType"] = "rental", ["rentalPackage"] = S(pkg, "key"),
            ["packageLabel"] = S(pkg, "label"), ["packageKm"] = pkgKm, ["packageHours"] = pkgHours, ["days"] = 1,
            ["outstation"] = false, ["distanceKm"] = pkgKm, ["totalKm"] = pkgKm, ["durationMin"] = pkgHours * 60,
        };
        return Finish(rc, bas, lines, warnings, new List<string>
        {
            $"Extra km ₹{N(D(rc, "rentalExtraKm"))}/km beyond {N(pkgKm)} km; extra time ₹{N(D(rc, "rentalExtraHour"))} per started hour beyond {N(pkgHours)} hours ({N(D(rc, "rentalGraceMin"))} min grace). Billed after the trip.",
            "Local use within Delhi NCR. Tolls, state permit/entry tax and parking (other than airport) are paid at actuals.",
        });
    }

    static JsonObject AirportFare(JsonNode rc, JsonNode p, string car)
    {
        var ap = Obj(rc, "airport") ?? throw new FareError("Choose the airport terminal");
        var at = Obj(p, "airportTrip");
        JsonObject? t = null;
        foreach (var x in Arr(ap, "terminals")) if (x is JsonObject o && S(o, "key") == S(at, "terminal")) { t = o; break; }
        if (t is null) throw new FareError("Choose the airport terminal");
        string dir = S(at, "dir") == "from" ? "from" : "to";
        double distanceKm = Num(p?["distanceKm"]), durationMin = Num(p?["durationMin"]);
        if (!(distanceKm > 0)) throw new FareError("Distance must be greater than 0");
        double seats = D(rc, "seats");
        if (Num(p?["passengers"], 1) > seats) throw new FareError($"{S(rc, "name")} seats max {N(seats)} passengers");
        var pickup = ParsePickup(p);
        var warnings = new List<string>(); var lines = new Lines();
        int extraBags = LuggageCheck(p, rc, warnings);
        var slabs = Arr(ap, "slabs");
        JsonObject? slab = null;
        foreach (var s in slabs) if (s is JsonObject so && distanceKm <= D(so, "upToKm")) { slab = so; break; }
        var last = (JsonObject)slabs[^1]!;
        string label = $"Airport transfer – {(dir == "to" ? "to" : "from")} {S(t, "name")}";
        double extraPerKm = D(ap, "extraPerKm");
        if (slab is not null) lines.Add(label, D(slab, "price"), $"fixed price up to {N(D(slab, "upToKm"))} km ({N(R2(distanceKm))} km) · airport entry & parking included");
        else
        {
            lines.Add(label, D(last, "price"), $"fixed price up to {N(D(last, "upToKm"))} km · airport entry & parking included");
            double over = Math.Ceiling(distanceKm - D(last, "upToKm"));
            lines.Add("Extra distance", over * extraPerKm, $"{N(over)} km × ₹{N(extraPerKm)}");
        }
        if (IsNight(pickup, rc)) lines.Add("Night charge", D(rc, "nightCharge"), $"pickup between {N(D(rc, "nightStartHour"))}:00 and 0{N(D(rc, "nightEndHour"))}:00");
        if (extraBags > 0) lines.Add("Extra luggage", extraBags * D(rc, "extraLuggagePerBag"), $"{extraBags} bag(s) × ₹{N(D(rc, "extraLuggagePerBag"))}");
        double wait = dir == "from" ? D(ap, "freeWaitPickupMin") : D(rc, "waitingFreeMin");
        string flight = S(at, "flight");
        var bas = new JsonObject
        {
            ["car"] = car, ["carName"] = S(rc, "name"), ["tripType"] = "airport", ["days"] = 1, ["outstation"] = false,
            ["airport"] = new JsonObject { ["dir"] = dir, ["terminal"] = S(t, "key"), ["terminalName"] = S(t, "name"), ["flight"] = flight, ["freeWaitMin"] = wait },
            ["distanceKm"] = R2(distanceKm), ["totalKm"] = R2(distanceKm), ["durationMin"] = JsRound(durationMin),
        };
        return Finish(rc, bas, lines, warnings, new List<string>
        {
            dir == "from"
                ? $"Free waiting {N(wait)} min after the pickup time{(flight != "" ? $" – we track flight {flight} and wait if it is late" : "")}, then ₹{N(D(rc, "waitingPerMin"))}/min."
                : $"Free waiting {N(wait)} min at your pickup, then ₹{N(D(rc, "waitingPerMin"))}/min. Reach the airport 2 h (domestic) / 3 h (international) before departure.",
            "Tolls paid at actuals.",
        });
    }

    static double ToRad(double d) => d * Math.PI / 180;
    static double DistKm(JsonNode a, JsonNode b)
    {
        double alat = D(a, "lat"), alng = D(a, "lng"), blat = D(b, "lat"), blng = D(b, "lng");
        double h = Math.Pow(Math.Sin(ToRad(blat - alat) / 2), 2) + Math.Cos(ToRad(alat)) * Math.Cos(ToRad(blat)) * Math.Pow(Math.Sin(ToRad(blng - alng) / 2), 2);
        return 12742 * Math.Asin(Math.Sqrt(h));
    }
    static JsonObject? PopularRoute(JsonNode rc, JsonNode? drop)
    {
        if (drop is null || !double.IsFinite(D(drop, "lat", double.NaN)) || !double.IsFinite(D(drop, "lng", double.NaN))) return null;
        double radius = D(rc, "routeRadiusKm");
        foreach (var r in Arr(rc, "popularRoutes")) if (r is JsonObject o && DistKm(o, drop) <= radius) return o;
        return null;
    }

    public static JsonObject CalculateFare(JsonNode rc, JsonNode p)
    {
        string car = S(p, "car"); if (car == "") car = "dzire";
        string tripTypeIn = S(p, "tripType");
        if (tripTypeIn == "rental") return RentalFare(rc, p, car);
        if (tripTypeIn == "airport") return AirportFare(rc, p, car);
        double distanceKm = Num(p?["distanceKm"]), durationMin = Num(p?["durationMin"]);
        if (!(distanceKm > 0)) throw new FareError("Distance must be greater than 0");
        string tripType = tripTypeIn == "roundtrip" ? "roundtrip" : "oneway";
        double days = Math.Max(1, Math.Floor(Num(p?["days"], 1)));
        double seats = D(rc, "seats");
        var warnings = new List<string>();
        if (Num(p?["passengers"], 1) > seats) throw new FareError($"{S(rc, "name")} seats max {N(seats)} passengers");

        var lug = Obj(p, "luggage");
        double bigBags = D(lug, "large") + D(lug, "medium"), smallBags = D(lug, "small");
        double extraBig = Math.Max(0, bigBags - D(Obj(rc, "luggage"), "large"));
        double extraSmall = Math.Max(0, smallBags - D(Obj(rc, "luggage"), "small"));
        if (extraBig > 2) throw new FareError("Luggage exceeds boot + carrier capacity of a Dzire (max 4 large/medium bags)");
        int extraBags = (int)(extraBig + extraSmall);
        if (extraBags > 0) warnings.Add($"{extraBags} bag(s) above free allowance – roof carrier will be arranged");

        var pickup = ParsePickup(p);
        double roundFactor = D(rc, "roundTripFactor");
        double totalKm = tripType == "roundtrip" ? distanceKm * roundFactor : distanceKm;
        bool outstation = tripType == "roundtrip" || distanceKm > D(rc, "outstationThresholdKm");
        var lines = new Lines();

        int maxStops = (int)D(rc, "maxStops", 3); if (maxStops == 0) maxStops = 3;
        int stops = (int)Math.Max(0, Math.Min(maxStops, Math.Floor(Num(p?["stops"]))));
        var drop = Obj(p, "drop");
        JsonObject? route = tripType == "oneway" && drop is not null ? PopularRoute(rc, drop) : null;
        string? fixedNote = null;
        double perKmRate = D(rc, "outstationPerKm"), da = D(rc, "driverAllowancePerDay"), drivingHours = D(rc, "drivingHoursPerDay");

        if (outstation)
        {
            double billableKm = tripType == "roundtrip" ? Math.Max(totalKm, D(rc, "outstationMinKm") * days) : totalKm;
            double daDays = tripType == "roundtrip" ? days : Math.Max(1, Math.Ceiling(durationMin / (drivingHours * 60)));
            double perKm = billableKm * perKmRate + da * daDays;
            double tol = D(rc, "routeKmTolerancePct");
            bool useFixed = route is not null && (stops > 0 ? D(route, "price") >= perKm : totalKm <= D(route, "km") * (1 + tol / 100));
            if (route is not null && useFixed)
            {
                bool hill = B(route, "hill");
                lines.Add($"Fixed route fare – Delhi NCR → {S(route, "to")}{(stops > 0 ? " (via your stops)" : "")}", D(route, "price"), $"one way, driver allowance included{(hill ? " (hill route)" : "")}");
                fixedNote = $"Fixed one-way price from Delhi NCR to {S(route, "to")}: ₹{N(D(route, "price"))}{(stops > 0 ? ", plus stops" : "")}.";
            }
            else
            {
                lines.Add("Distance charge", billableKm * perKmRate, $"{N(R2(billableKm))} km × ₹{N(perKmRate)}/km{(billableKm > totalKm ? $" (min {N(D(rc, "outstationMinKm"))} km/day)" : "")}");
                lines.Add("Driver allowance", da * daDays, tripType == "roundtrip" ? $"{N(daDays)} day(s) × ₹{N(da)}" : $"₹{N(da)} per {N(drivingHours)} h of driving × {N(daDays)}");
            }
        }
        else
        {
            double includedKm = D(rc, "includedKm"), perKm = D(rc, "perKm"), perMinute = D(rc, "perMinute"), minFare = D(rc, "minFare");
            lines.Add("Base fare", D(rc, "baseFare"), $"includes first {N(includedKm)} km");
            double extraKm = Math.Max(0, totalKm - includedKm);
            lines.Add("Distance charge", extraKm * perKm, $"{N(R2(extraKm))} km × ₹{N(perKm)}/km");
            lines.Add("Ride time charge", durationMin * perMinute, $"{N(JsRound(durationMin))} min × ₹{N(perMinute)}/min");
            if (lines.Subtotal < minFare) lines.Add("Minimum fare adjustment", minFare - lines.Subtotal, $"minimum fare ₹{N(minFare)}");
        }
        if (stops > 0) lines.Add($"Stops on the way ({stops})", stops * D(rc, "stopCharge"), $"{stops} × ₹{N(D(rc, "stopCharge"))}, each includes {N(D(rc, "stopFreeWaitMin"))} min waiting");
        if (IsNight(pickup, rc)) lines.Add("Night charge", D(rc, "nightCharge"), $"pickup between {N(D(rc, "nightStartHour"))}:00 and 0{N(D(rc, "nightEndHour"))}:00");
        if (B(p, "airport")) lines.Add("Airport entry / parking", D(rc, "airportCharge"));
        if (extraBags > 0) lines.Add("Extra luggage", extraBags * D(rc, "extraLuggagePerBag"), $"{extraBags} bag(s) × ₹{N(D(rc, "extraLuggagePerBag"))}");

        var bas = new JsonObject
        {
            ["car"] = car, ["carName"] = S(rc, "name"), ["tripType"] = tripType, ["days"] = days, ["outstation"] = outstation, ["stops"] = stops,
        };
        if (route is not null && fixedNote is not null) bas["fixedRoute"] = S(route, "key");
        bas["distanceKm"] = R2(distanceKm); bas["totalKm"] = R2(totalKm); bas["durationMin"] = JsRound(durationMin);
        var notes = new List<string>();
        if (fixedNote is not null) notes.Add(fixedNote);
        notes.Add("Tolls, state permit/entry tax and parking (other than airport) are paid at actuals.");
        notes.Add($"Free waiting {N(D(rc, "waitingFreeMin"))} min, then ₹{N(D(rc, "waitingPerMin"))}/min.");
        return Finish(rc, bas, lines, warnings, notes);
    }

    public static JsonObject RentalExtras(JsonNode rc, JsonNode p)
    {
        var pkg = RentalPackage(rc, S(p, "rentalPackage")) ?? throw new FareError("Not a rental booking");
        double km = Math.Max(0, Num(p?["actualKm"])), hrs = Math.Max(0, Num(p?["actualHours"]));
        double pkgKm = D(pkg, "km"), pkgHours = D(pkg, "hours");
        double extraKm = Math.Max(0, Math.Ceiling(km - pkgKm));
        double overMin = hrs * 60 - pkgHours * 60;
        double extraHours = overMin > D(rc, "rentalGraceMin") ? Math.Ceiling(overMin / 60) : 0;
        var lines = new Lines();
        double exKmRate = D(rc, "rentalExtraKm"), exHrRate = D(rc, "rentalExtraHour");
        if (extraKm > 0) lines.Add("Extra km", extraKm * exKmRate, $"{N(extraKm)} km × ₹{N(exKmRate)} ({N(R2(km))} km driven, {N(pkgKm)} km included)");
        if (extraHours > 0) lines.Add("Extra hours", extraHours * exHrRate, $"{N(extraHours)} h × ₹{N(exHrRate)} ({N(R2(hrs))} h used, {N(pkgHours)} h included)");
        var bas = new JsonObject { ["actualKm"] = R2(km), ["actualHours"] = R2(hrs), ["extraKm"] = extraKm, ["extraHours"] = extraHours };
        return Finish(rc, bas, lines, new List<string>(), new List<string>());
    }
}

public sealed class FareError : Exception { public FareError(string m) : base(m) { } }
