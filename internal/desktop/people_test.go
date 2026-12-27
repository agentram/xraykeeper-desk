package desktop

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"slices"
	"strings"
	"testing"
	"time"

	"xraykeeper/internal/machine/protocol"
	"xraykeeper/internal/model"
	operations "xraykeeper/internal/operations/api"
	"xraykeeper/internal/store/local"
)

const peopleFile = "../../apps/desktop/frontend/src/desk/testdata/people-answers.json"

// TestCoreAnswersAboutPeopleAndGroups asks the real worker and compares its answers with the file that
// the tests of the page use: groups, people, previews and the problems of a list. After a change of Core
// run it with XRAYKEEPER_UPDATE_TESTDATA=1, and then the tests of the page.
func TestCoreAnswersAboutPeopleAndGroups(t *testing.T) {
	t.Setenv("XRAYKEEPER_DESKTOP_WORKER_TEST", "command")
	ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
	defer cancel()
	cfg := helperConfig(t)
	peopleWorkspace(t, ctx, cfg.DataDir, false)
	w := launch(t, ctx, cfg)
	groups, err := w.Groups(ctx)
	if err != nil || len(groups) != 0 {
		t.Fatalf("groups before the first one: %v, %v", groups, err)
	}
	first := review(t, ctx, w, "group.create", map[string]string{"servers": "home", "users": "anna"}, "Family")
	w.Close()

	// One server is out of use, and the access of olga is turned off.
	switchOff(t, ctx, cfg.DataDir)
	w = launch(t, ctx, cfg)
	idle := review(t, ctx, w, "user.many.disable", map[string]string{"people": "anna\nboris\n"})
	turnOn := review(t, ctx, w, "user.many.expiry-set", map[string]string{"people": "anna\nolga\n", "date": "2040-01-01"})
	w.Close()

	cfg.DataDir = t.TempDir()
	peopleWorkspace(t, ctx, cfg.DataDir, true)
	w = launch(t, ctx, cfg)
	if groups, err = w.Groups(ctx); err != nil || len(groups) != 3 {
		t.Fatalf("groups: %v, %v", groups, err)
	}
	users, err := w.Users(ctx, "")
	if err != nil || len(users.Items) != 4 {
		t.Fatalf("users: %+v, %v", users, err)
	}
	many := map[string]string{"people": "anna\nboris\n"}
	with := func(more ...string) map[string]string {
		values := map[string]string{"people": many["people"]}
		for i := 0; i < len(more); i += 2 {
			values[more[i]] = more[i+1]
		}
		return values
	}
	answers := map[string]any{"groups": groups, "users": users.Items, "previews": map[string]any{
		"firstGroup":   first,
		"disableIdle":  idle,
		"turnOn":       turnOn,
		"extend":       review(t, ctx, w, "user.many.expiry-set", with("date", "2040-01-01")),
		"disable":      review(t, ctx, w, "user.many.disable", many),
		"remove":       review(t, ctx, w, "user.many.rm", many),
		"add":          review(t, ctx, w, "user.many.add", map[string]string{"people": "username,group\ndan,Family\nemma,\n"}),
		"removeGroup":  review(t, ctx, w, "group.remove", nil, "Family"),
		"takeOut":      review(t, ctx, w, "group.users", map[string]string{"remove": "anna"}, "Family"),
		"noServerLeft": review(t, ctx, w, "group.servers", map[string]string{"remove": "home", "allow-no-server": "true"}, "Family"),
		"serverOff":    review(t, ctx, w, "server.disable", map[string]string{"allow-no-server": "true"}, "home"),
	}}
	var problems []string
	for _, list := range []string{
		"username,uuid,quota-bytes,expiry,group\nx1,bad,,,\nx2,,many,,\nx3,,,soon,\n,,,2040-01-01,\nx5,,,,Nobody\nx6 x6,,,,\nanna,,,,\nx7,,,,\nx7,,,,\nBORIS,,,,\n" +
			"x8,33333333-3333-4333-8333-333333333333,,,\nx9,33333333-3333-4333-8333-333333333333,,,\n",
		"name,age\nanna,5", "username,age\nanna,5", "username\nanna,5", "username\n\"anna", " \n",
		"username\n" + strings.Repeat("anna\n", 25),
	} {
		problems = append(problems, refused(t, ctx, w, "user.many.add", map[string]string{"people": list})...)
	}
	problems = append(problems, refused(t, ctx, w, "user.many.disable", map[string]string{"people": "nobody\n"})...)
	answers["problems"] = problems

	raw, err := json.MarshalIndent(answers, "", " ")
	if err != nil {
		t.Fatal(err)
	}
	raw = append(raw, '\n')
	if os.Getenv("XRAYKEEPER_UPDATE_TESTDATA") != "" {
		if err := os.WriteFile(peopleFile, raw, 0o644); err != nil {
			t.Fatal(err)
		}
	}
	want, err := os.ReadFile(peopleFile)
	if err != nil {
		t.Fatal(err)
	}
	if string(raw) != string(want) {
		t.Errorf("Core answers\n%s\nthe page is tested with\n%s", raw, want)
	}

	// Without the yes of the person Core refuses and names the people, also before a server goes out of use.
	for _, request := range []operations.Request{
		{Action: "group.servers", Arguments: []string{"Family"}, Values: map[string]string{"remove": "home"}},
		{Action: "server.disable", Arguments: []string{"home"}},
	} {
		got, err := w.OperationReview(ctx, request)
		if err != nil || got.Plan != nil || got.Code != "PERSON_WITHOUT_SERVER" || !slices.Equal(got.Problems, []string{"anna"}) {
			t.Errorf("%s: %+v, %v", request.Action, got, err)
		}
	}
	// Other callers get the code alone.
	var refusal *protocol.Error
	if _, err := w.OperationPlan(ctx, operations.Request{Action: "user.many.add", Values: map[string]string{"people": "anna"}}); !errors.As(err, &refusal) || err.Error() != "USER_ASSIGNMENT_CONFLICT" {
		t.Errorf("plan: %v", err)
	}
}

func switchOff(t *testing.T, ctx context.Context, dir string) {
	t.Helper()
	store, err := local.Open(ctx, dir)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	servers, err := store.ListServers(ctx)
	if err != nil {
		t.Fatal(err)
	}
	var changes local.UserChanges
	for _, server := range servers {
		user := model.User{ServerID: server.ID, Username: "olga", Email: "olga@global", UUID: strings.Repeat("5", 8) + "-1111-4111-8111-111111111111", QuotaEnabled: true}
		changes.Add = append(changes.Add, &user)
	}
	if err := store.SaveUserChanges(ctx, changes); err != nil {
		t.Fatal(err)
	}
	servers[1].Enabled = false
	if err := store.UpdateServer(ctx, &servers[1]); err != nil {
		t.Fatal(err)
	}
}

func launch(t *testing.T, ctx context.Context, cfg Config) *Worker {
	t.Helper()
	w, err := Launch(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(w.Close)
	return w
}

// review returns the preview of an action without what is new each time.
func review(t *testing.T, ctx context.Context, w *Worker, action string, values map[string]string, args ...string) operations.Plan {
	t.Helper()
	got, err := w.OperationReview(ctx, operations.Request{Action: action, Values: values, Arguments: args})
	if err != nil || got.Plan == nil {
		t.Fatalf("%s: %+v, %v", action, got, err)
	}
	plan := *got.Plan
	plan.ID, plan.Digest, plan.CreatedAt = "plan", "digest", time.Date(2027, 1, 1, 0, 0, 0, 0, time.UTC)
	return plan
}

func refused(t *testing.T, ctx context.Context, w *Worker, action string, values map[string]string) []string {
	t.Helper()
	got, err := w.OperationReview(ctx, operations.Request{Action: action, Values: values})
	if err != nil || got.Plan != nil || got.Code == "" || len(got.Problems) == 0 {
		t.Fatalf("%q: %+v, %v", values["people"], got, err)
	}
	return got.Problems
}

// peopleWorkspace has two servers. With groups, anna uses one of them, boris both, clara none, and
// peter is in no group.
func peopleWorkspace(t *testing.T, ctx context.Context, dir string, grouped bool) {
	t.Helper()
	store, err := local.Open(ctx, dir)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	var servers []int64
	for _, name := range []string{"home", "spare"} {
		server := &model.Server{
			Name: name, Role: model.ServerRoleVPN, Enabled: true, Host: "198.51.100.20", Domain: "198.51.100.20", SSHUser: "fixture", SSHPort: 22,
			XrayVersion: "26.12.22", RealityPrivateKey: "fixture-private-marker", RealityPublicKey: strings.Repeat("A", 43),
			RealityShortIDs: "abcd", RealityServerName: "fixture.invalid", RealityTarget: "fixture.invalid:443", PrimaryProfile: model.TransportProfileRealityTCPVision,
		}
		if err := store.AddServer(ctx, server); err != nil {
			t.Fatal(err)
		}
		servers = append(servers, server.ID)
	}
	end := time.Date(2039, 1, 1, 0, 0, 0, 0, time.UTC)
	person := func(name, id string) model.User {
		return model.User{Username: name, Email: name + "@global", UUID: strings.Repeat(id, 8) + "-1111-4111-8111-111111111111", Enabled: true, QuotaEnabled: true, ExpiryDate: &end}
	}
	var changes local.UserChanges
	on := map[string][]int64{"anna": servers[:1], "boris": servers, "peter": servers}
	if !grouped {
		on = map[string][]int64{"anna": servers, "boris": servers}
	}
	for i, name := range []string{"anna", "boris", "peter"} {
		for _, server := range on[name] {
			user := person(name, string(rune('1'+i)))
			user.ServerID = server
			changes.Add = append(changes.Add, &user)
		}
	}
	if grouped {
		changes.SetGroups, changes.WithoutServer = true, []model.User{person("clara", "4")}
		changes.Groups = []model.Group{{Name: "Family", Servers: servers[:1], People: []string{"anna", "boris"}}, {Name: "Work", Servers: servers[1:], People: []string{"boris"}}, {Name: "Later", Servers: []int64{}, People: []string{"clara"}}}
	}
	if err := store.SaveUserChanges(ctx, changes); err != nil {
		t.Fatal(err)
	}
}
