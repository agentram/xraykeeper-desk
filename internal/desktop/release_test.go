package desktop

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"

	"xraykeeper/internal/version"
)

const releaseBody = "Embeds Core 99.1.0. Update Desk and the\r\ncommand line together.\r\n\r\n" +
	"- **Groups of people.** Choose who uses\r\n  which server (#15, #16).\r\n" +
	"- A [guide](https://example.com) for `brew`. More words.\r\n\r\n## Packages\r\n\r\n- macOS: `shasum`\r\n"

// releaseServer counts the requests and answers with this release, or with an error for an empty tag.
func releaseServer(t *testing.T, tag, body string) (*Releases, *[]*http.Request, func(time.Duration)) {
	t.Helper()
	var requests []*http.Request
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		requests = append(requests, r)
		if tag == "" {
			http.Error(w, "blocked", http.StatusForbidden)
			return
		}
		_ = json.NewEncoder(w).Encode(map[string]string{"tag_name": tag, "body": body, "html_url": "https://example.com/elsewhere"})
	}))
	t.Cleanup(server.Close)
	r := NewReleases("0.18.0", t.TempDir(), server.URL)
	now := time.Date(2027, 1, 1, 0, 0, 0, 0, time.UTC)
	r.now = func() time.Time { return now }
	return r, &requests, func(d time.Duration) { now = now.Add(d) }
}

func TestNewVersionIsLookedForOnceADay(t *testing.T) {
	r, requests, pass := releaseServer(t, "0.19.0", releaseBody)
	ctx := context.Background()
	r.look(ctx)
	if len(*requests) != 0 {
		t.Fatal("Desk asked at its first start, before anybody could turn it off")
	}
	for range 4 {
		pass(23 * time.Hour)
		r.look(ctx)
		r.look(ctx)
	}
	if len(*requests) != 2 {
		t.Fatalf("%d requests in 92 hours", len(*requests))
	}
	want := ReleaseStatus{Available: true, On: true, Latest: "0.19.0", Servers: "yes", Installed: "download",
		News: []string{"Groups of people", "A guide for brew"}}
	if got := r.Status(); !reflect.DeepEqual(got, want) {
		t.Errorf("status = %+v", got)
	}
	if page := r.Page(); page != "https://github.com/agentram/xraykeeper-desk/releases/tag/0.19.0" {
		t.Errorf("page = %s", page)
	}
	// The same for everybody: no version, no cookie, nothing about the computer.
	header := (*requests)[0].Header
	header.Del("Accept-Encoding")
	if want := (http.Header{"Accept": {"application/vnd.github+json"}, "User-Agent": {"xraykeeper-desk"}}); !reflect.DeepEqual(header, want) || (*requests)[0].URL.RawQuery != "" {
		t.Errorf("the request has %v %s", header, (*requests)[0].URL)
	}
	info, err := os.Stat(r.path)
	if err != nil || info.Mode().Perm()&0o077 != 0 && os.PathSeparator == '/' {
		t.Errorf("settings: %v %v", info, err)
	}
}

func TestNewVersionCanBeTurnedOff(t *testing.T) {
	r, requests, pass := releaseServer(t, "0.19.0", releaseBody)
	ctx := context.Background()
	if err := r.Configure(false); err != nil {
		t.Fatal(err)
	}
	pass(48 * time.Hour)
	r.look(ctx)
	if got := r.Status(); len(*requests) != 0 || got.On || got.Latest != "" {
		t.Fatalf("%d requests, %+v", len(*requests), got)
	}
	// A damaged file can hold a "no".
	if err := os.WriteFile(r.path, []byte("{"), 0o600); err != nil {
		t.Fatal(err)
	}
	r.look(ctx)
	if len(*requests) != 0 || r.Status().On {
		t.Fatal("a damaged choice turned it on")
	}
	if err := r.Configure(true); err != nil {
		t.Fatal(err)
	}
	r.look(ctx)
	if len(*requests) != 1 || r.Status().Latest != "0.19.0" {
		t.Fatalf("%d requests, %+v", len(*requests), r.Status())
	}
	if err := r.Configure(false); err != nil || r.Status().Latest != "" || r.Page() != "" {
		t.Fatalf("the note stays after it was turned off: %v %+v", err, r.Status())
	}
}

func TestNewVersionStaysQuietWhenNothingIsKnown(t *testing.T) {
	ctx := context.Background()
	for name, tc := range map[string]struct {
		own, tag, body string
		requests       int
		servers        string
	}{
		"blocked":           {"0.18.0", "", "", 1, ""},
		"same version":      {"0.18.0", "0.18.0", releaseBody, 1, ""},
		"older version":     {"0.18.0", "0.9.9", releaseBody, 1, ""},
		"strange version":   {"0.18.0", "../../evil", releaseBody, 1, ""},
		"development build": {"dev", "0.19.0", releaseBody, 0, ""},
	} {
		t.Run(name, func(t *testing.T) {
			r, requests, pass := releaseServer(t, tc.tag, tc.body)
			r.own = tc.own
			r.look(ctx)
			pass(25 * time.Hour)
			r.look(ctx)
			pass(time.Hour)
			r.look(ctx)
			if got := r.Status(); len(*requests) != tc.requests || got.Latest != "" || r.Page() != "" || got.Available != (tc.own != "dev") {
				t.Errorf("%d requests, %+v", len(*requests), got)
			}
		})
	}
	// No place to save the time of a request means no request.
	r, requests, pass := releaseServer(t, "0.19.0", releaseBody)
	r.path = filepath.Join(r.path, "no", "folder")
	if err := os.WriteFile(filepath.Dir(filepath.Dir(r.path)), nil, 0o600); err != nil {
		t.Fatal(err)
	}
	pass(48 * time.Hour)
	r.look(ctx)
	r.look(ctx)
	if len(*requests) != 0 {
		t.Error("Desk asked without a saved time")
	}
	// A clock that was years ahead does not stop the look for years.
	r, requests, pass = releaseServer(t, "0.19.0", releaseBody)
	if err := r.save(releaseRecord{AskedAt: r.now().AddDate(9, 0, 0)}); err != nil {
		t.Fatal(err)
	}
	r.look(ctx)
	pass(25 * time.Hour)
	r.look(ctx)
	if len(*requests) != 1 {
		t.Errorf("%d requests after a wrong clock", len(*requests))
	}
}

func TestNewVersionSaysWhetherServersNeedADeploy(t *testing.T) {
	for body, want := range map[string]string{
		"Embeds Core " + version.Current() + ". Text": "no",
		"Embeds Core 99.0.0.":                         "yes",
		"A small fix.":                                "",
	} {
		r, _, pass := releaseServer(t, "0.18.1", body)
		if err := r.Configure(true); err != nil {
			t.Fatal(err)
		}
		pass(25 * time.Hour)
		r.look(context.Background())
		if got := r.Status(); got.Latest != "0.18.1" || got.Servers != want {
			t.Errorf("%q: %+v, want %q", body, got, want)
		}
	}
}

func TestNewsOfAReleaseAreShort(t *testing.T) {
	news := releaseNews("- plain point (#3)\n" + strings.Repeat("- **"+strings.Repeat("x", 300)+"**\n", 9))
	if len(news) != maxNews || news[0] != "plain point" || len([]rune(news[1])) != maxNewsLine+1 {
		t.Errorf("news = %q", news)
	}
	if news := releaseNews("text only\n\n## Packages\n\n- a file\n"); news != nil {
		t.Errorf("news = %q", news)
	}
}

func TestWayOfUpdateFollowsTheInstallation(t *testing.T) {
	brew := t.TempDir()
	if err := os.MkdirAll(filepath.Join(brew, "Caskroom", packageName), 0o700); err != nil {
		t.Fatal(err)
	}
	const app = "/Applications/XrayKeeper Desk.app/Contents/MacOS/xraykeeper-desk"
	for _, tc := range []struct{ executable, brew, want string }{
		{app, brew, "homebrew"},
		{app, t.TempDir(), "download"},
		{"/opt/xraykeeper-desk/xraykeeper-desk", brew, "download"},
		{`C:\Users\anna\scoop\apps\xraykeeper-desk\current\xraykeeper-desk.exe`, brew, "scoop"},
		{`C:\Users\anna\Downloads\xraykeeper-desk\xraykeeper-desk.exe`, brew, "download"},
	} {
		if got := installedFrom(tc.executable, []string{tc.brew}); got != tc.want {
			t.Errorf("%s: %s, want %s", tc.executable, got, tc.want)
		}
	}
}
