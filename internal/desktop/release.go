package desktop

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"xraykeeper/internal/version"
)

const (
	// ReleaseAPI is the only address that Desk itself asks.
	ReleaseAPI  = "https://api.github.com/repos/agentram/xraykeeper-desk/releases/latest"
	releasePage = "https://github.com/agentram/xraykeeper-desk/releases/tag/"

	releaseEvery = 24 * time.Hour
	// releaseLook is how often Desk looks at the clock, which is not a request.
	releaseLook    = 10 * time.Minute
	releaseTimeout = 15 * time.Second
	maxRelease     = 1 << 20
	maxNews        = 6
	maxNewsLine    = 200

	// Names of Desk in Homebrew and Scoop.
	packageName = "xraykeeper-desk"
)

// Releases asks GitHub at most once a day whether there is a newer Desk. The request says nothing about
// the person, the servers or this copy of Desk. Nothing is downloaded or installed.
type Releases struct {
	own, path, url string
	client         *http.Client
	now            func() time.Time
	// installed names what installed Desk.
	installed string

	mu sync.Mutex
}

// releaseRecord is what Desk saves about new versions.
type releaseRecord struct {
	Off bool `json:"off"`
	// AskedAt is the last request, also one that did not work.
	AskedAt time.Time `json:"askedAt"`
	Latest  string    `json:"latest,omitempty"`
	News    []string  `json:"news,omitempty"`
	Core    string    `json:"core,omitempty"`
}

// ReleaseStatus is what the page shows about new versions.
type ReleaseStatus struct {
	// Available is false for a build that has no version of its own.
	Available bool `json:"available"`
	// On is the choice of the person.
	On bool `json:"on"`
	// Latest is empty when there is nothing newer.
	Latest string   `json:"latest,omitempty"`
	News   []string `json:"news,omitempty"`
	// Servers says whether the servers need a deploy after the update: yes, no, or empty when the
	// release does not say it.
	Servers string `json:"servers,omitempty"`
	// Installed is homebrew, scoop or download.
	Installed string `json:"installed"`
}

// NewReleases keeps the choice of the person in settingsDir. own is the version of this Desk, and url is
// ReleaseAPI outside of tests.
func NewReleases(own, settingsDir, url string) *Releases {
	client := &http.Client{Timeout: releaseTimeout, CheckRedirect: func(next *http.Request, via []*http.Request) error {
		if len(via) > 3 || next.URL.Scheme != via[0].URL.Scheme || next.URL.Host != via[0].URL.Host {
			return errors.New("the answer leads to another place")
		}
		return nil
	}}
	return &Releases{own: own, path: filepath.Join(settingsDir, "new-versions.json"), url: url, client: client, now: time.Now, installed: installedBy()}
}

func (r *Releases) load() (releaseRecord, error) {
	var record releaseRecord
	raw, err := os.ReadFile(r.path)
	if errors.Is(err, os.ErrNotExist) {
		return record, err
	}
	if err == nil {
		err = json.Unmarshal(raw, &record)
	}
	if err != nil {
		// The person may have turned it off.
		return releaseRecord{Off: true}, err
	}
	return record, nil
}

func (r *Releases) save(record releaseRecord) error {
	temporary, err := writeBeside(r.path, record)
	if err != nil {
		return err
	}
	if err := os.Rename(temporary, r.path); err != nil {
		_ = os.Remove(temporary)
		return err
	}
	return nil
}

func (r *Releases) available() bool { return parseVersion(r.own) != nil }

// Status makes no request.
func (r *Releases) Status() ReleaseStatus {
	r.mu.Lock()
	record, _ := r.load()
	r.mu.Unlock()
	status := ReleaseStatus{Available: r.available(), On: !record.Off, Installed: r.installed}
	if status.Available && status.On && newer(record.Latest, r.own) {
		status.Latest, status.News = record.Latest, record.News
		if record.Core != "" {
			status.Servers = "no"
			if newer(record.Core, version.Current()) {
				status.Servers = "yes"
			}
		}
	}
	return status
}

// Page is the page of the newer release, or empty.
func (r *Releases) Page() string {
	if latest := r.Status().Latest; latest != "" {
		return releasePage + latest
	}
	return ""
}

// Configure turns the look for new versions on or off.
func (r *Releases) Configure(on bool) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	record, _ := r.load()
	record.Off = !on
	if r.save(record) != nil {
		return errors.New("RELEASE_SETTINGS_NOT_SAVED")
	}
	return nil
}

// Watch looks once a day while Desk is open.
func (r *Releases) Watch(ctx context.Context) {
	timer := time.NewTicker(releaseLook)
	defer timer.Stop()
	for r.look(ctx); ; r.look(ctx) {
		select {
		case <-ctx.Done():
			return
		case <-timer.C:
		}
	}
}

// look asks GitHub when a day has passed. A failure waits for the next day and is not reported.
func (r *Releases) look(ctx context.Context) {
	if !r.available() || !r.due() {
		return
	}
	latest, news, core, err := r.ask(ctx)
	if err != nil {
		return
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	if record, err := r.load(); err == nil {
		record.Latest, record.News, record.Core = latest, news, core
		_ = r.save(record)
	}
}

// due takes the turn of this day before the request, so a request that fails is not repeated. Without a
// saved time there is no request: Desk could not keep to one a day.
func (r *Releases) due() bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	record, err := r.load()
	first := errors.Is(err, os.ErrNotExist)
	if err != nil && !first || record.Off {
		return false
	}
	now := r.now()
	// The first look is a day after the first start, so there is time to turn it off. After a wrong
	// clock the day starts again.
	wait := first || record.AskedAt.After(now)
	if !wait && now.Sub(record.AskedAt) < releaseEvery {
		return false
	}
	record.AskedAt = now
	return r.save(record) == nil && !wait
}

func (r *Releases) ask(ctx context.Context) (latest string, news []string, core string, err error) {
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, r.url, nil)
	if err != nil {
		return "", nil, "", err
	}
	request.Header.Set("Accept", "application/vnd.github+json")
	// GitHub asks for a name of the program. It has no version, so it is the same for everybody.
	request.Header.Set("User-Agent", packageName)
	response, err := r.client.Do(request)
	if err != nil {
		return "", nil, "", err
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return "", nil, "", errors.New(response.Status)
	}
	var release struct {
		Tag  string `json:"tag_name"`
		Body string `json:"body"`
	}
	if err := json.NewDecoder(io.LimitReader(response.Body, maxRelease)).Decode(&release); err != nil {
		return "", nil, "", err
	}
	if parseVersion(release.Tag) == nil {
		return "", nil, "", errors.New("the release has no version")
	}
	if match := embeddedCore.FindStringSubmatch(release.Body); match != nil {
		core = match[1]
	}
	return release.Tag, releaseNews(release.Body), core, nil
}

var (
	versionText  = regexp.MustCompile(`^(\d{1,6})\.(\d{1,6})\.(\d{1,6})$`)
	embeddedCore = regexp.MustCompile(`\bEmbeds Core (\d+\.\d+\.\d+)\b`)
	issueNumbers = regexp.MustCompile(` ?\(#\d+(, #\d+)*\)`)
	markdownLink = regexp.MustCompile(`\[([^\]]*)\]\([^)]*\)`)
)

func parseVersion(text string) []int {
	match := versionText.FindStringSubmatch(text)
	if match == nil {
		return nil
	}
	parts := make([]int, 3)
	for i := range parts {
		parts[i], _ = strconv.Atoi(match[i+1])
	}
	return parts
}

func newer(a, b string) bool {
	x, y := parseVersion(a), parseVersion(b)
	if x == nil || y == nil {
		return false
	}
	for i := range x {
		if x[i] != y[i] {
			return x[i] > y[i]
		}
	}
	return false
}

// releaseNews takes the points of the changelog out of the text of a release: the part in bold, or else
// the first sentence. The changelog ends at the first heading.
func releaseNews(body string) []string {
	var points []string
	open := false
	for line := range strings.Lines(body) {
		line = strings.TrimRight(line, "\r\n")
		if strings.HasPrefix(line, "#") {
			break
		}
		if point, ok := strings.CutPrefix(line, "- "); ok {
			points, open = append(points, point), true
		} else if open && strings.HasPrefix(line, "  ") {
			points[len(points)-1] += " " + strings.TrimSpace(line)
		} else {
			open = false
		}
	}
	var news []string
	for _, point := range points {
		if bold, _, ok := strings.Cut(strings.TrimPrefix(point, "**"), "**"); ok && strings.HasPrefix(point, "**") {
			point = bold
		} else if sentence, _, ok := strings.Cut(point, ". "); ok {
			point = sentence
		}
		point = markdownLink.ReplaceAllString(issueNumbers.ReplaceAllString(point, ""), "$1")
		point = strings.TrimRight(strings.TrimSpace(strings.NewReplacer("**", "", "`", "").Replace(point)), ".,:;")
		if point == "" {
			continue
		}
		if utf8.RuneCountInString(point) > maxNewsLine {
			point = string([]rune(point)[:maxNewsLine]) + "…"
		}
		if news = append(news, point); len(news) == maxNews {
			break
		}
	}
	return news
}

// installedBy tells how Desk came to this computer, because it is updated the same way.
func installedBy() string {
	executable, err := os.Executable()
	if err != nil {
		return "download"
	}
	return installedFrom(executable, []string{"/opt/homebrew", "/usr/local"})
}

func installedFrom(executable string, brews []string) string {
	path := strings.ToLower(strings.ReplaceAll(executable, `\`, "/"))
	if strings.Contains(path, "/scoop/apps/"+packageName+"/") {
		return "scoop"
	}
	// Homebrew moves the app to Applications and keeps a folder for it.
	if strings.Contains(path, ".app/contents/macos/") {
		for _, brew := range brews {
			if info, err := os.Stat(filepath.Join(brew, "Caskroom", packageName)); err == nil && info.IsDir() {
				return "homebrew"
			}
		}
	}
	return "download"
}
