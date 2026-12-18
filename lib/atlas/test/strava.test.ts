import { jest } from "@jest/globals";
import { loadStrava, parseStravaPage, parseStravaUrl } from "../strava";

const activity = "https://www.strava.com/activities/21243979006";
const route = "https://www.strava.com/routes/3493325358185148438";

afterEach(() => { jest.restoreAllMocks(); });

test("canonicalizes full links, discards share parameters and preserves 64-bit route IDs", () => {
    expect(parseStravaUrl(" m.strava.com/activities/21243979006/?share=abc#comments ")).toEqual({
        kind: "activities", id: "21243979006", url: activity
    });
    expect(parseStravaUrl("https://strava-embeds.com/route/3493325358185148438")).toEqual({
        kind: "routes", id: "3493325358185148438", url: route
    });
});

test("never sends access tokens to other hosts or attempts anonymous API calls", async () => {
    const request = jest.spyOn(globalThis, "fetch");
    for (const invalid of [
        "https://www.strava.com.fake.test/routes/123", "https://user@www.strava.com/routes/123",
        "strava.com/segments/4", "strava.com/routes/1/extra", "https://strava.app.link/abc"
    ]) await expect(loadStrava(invalid, "example-token")).rejects.toThrow(/Strava/);
    await expect(loadStrava(activity)).rejects.toThrow(/GPX/);
    expect(request).not.toHaveBeenCalled();
});

test("requests only GPS coordinates for the supplied activity and turns data gaps into separate lines", async () => {
    const request = jest.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({
        latlng: { data: [[37, -122], [38, -122], null, [39, -121], [40, -121]] }
    }));
    await expect(loadStrava(activity + "?untrusted=value", "example-token")).resolves.toEqual([
        [[-122, 37], [-122, 38]], [[-121, 39], [-121, 40]]
    ]);
    expect(request).toHaveBeenCalledWith(
        "https://www.strava.com/api/v3/activities/21243979006/streams?keys=latlng&key_by_type=true",
        expect.objectContaining({ headers: { Authorization: "Bearer example-token" }, redirect: "error",
            credentials: "omit", cache: "no-store" })
    );
});

test("reads the latlng stream from route results", async () => {
    const request = jest.spyOn(globalThis, "fetch").mockResolvedValue(Response.json([
        { type: "distance", data: [0, 12] },
        { type: "latlng", data: [[30.2, 120.1], [30.201, 120.102]] }
    ]));
    await expect(loadStrava(route, "example-token")).resolves.toEqual([[[120.1, 30.2], [120.102, 30.201]]]);
    expect(request.mock.calls[0][0]).toBe("https://www.strava.com/api/v3/routes/3493325358185148438/streams");
});

test("unavailable or missing tracks are distinct from GPS tracks outside the selected map", async () => {
    jest.spyOn(globalThis, "fetch")
        .mockResolvedValueOnce(new Response(null, { status: 401 }))
        .mockResolvedValueOnce(Response.json({ latlng: { data: [] } }))
        .mockResolvedValueOnce(Response.json({ latlng: { data: [[91, 0], [88, 10]] } }));
    await expect(loadStrava(activity, "expired")).rejects.toThrow(/activity:read/);
    await expect(loadStrava(activity, "example-token")).rejects.toThrow(/no usable GPS/);
    await expect(loadStrava(activity, "example-token")).rejects.toThrow(/invalid GPS/);
});

test("reads only the coordinate JSON in saved route embeds, without executing HTML", () => {
    const html = `<script>throw new Error('script ran')</script>
        <script type='application/json' id="__ROUTE_DATA__">
            {"coordinates":[[-122.2,37.4,20],[-122.21,37.41,22]]}
        </script>`;
    expect(parseStravaPage(html)).toEqual([[[-122.2, 37.4], [-122.21, 37.41]]]);
    expect(() => parseStravaPage(html.replace("application/json", "text/javascript"))).toThrow(/no route/);
    expect(() => parseStravaPage(html.replace("37.4", "null"))).toThrow(/invalid GPS/);
    expect(() => parseStravaPage('<img src="static-map.png">')).toThrow(/GPX/);
});
