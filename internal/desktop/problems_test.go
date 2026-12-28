package desktop

import "testing"

func TestProblemsAnswerKeepsTheReasonOfCore(t *testing.T) {
	failed := &CommandError{Code: "COMMAND_FAILED"}
	for _, tc := range []struct {
		name, out  string
		err        error
		data, code string
	}{
		{"servers", `{"ok":true,"data":{"servers":[]}}`, nil, `{"servers":[]}`, ""},
		{"a reason", `{"ok":false,"error":{"code":"NO_ENABLED_SERVERS","message":"none"}}`, failed, "", "NO_ENABLED_SERVERS"},
		{"no document", "", failed, "", "COMMAND_FAILED"},
		{"something else", "text", nil, "", "OPERATION_RESULT_UNAVAILABLE"},
		{"cut in the middle", `{"ok":true,"data":{"serv`, nil, "", "OPERATION_RESULT_UNAVAILABLE"},
	} {
		data, err := problemsAnswer(tc.out, tc.err)
		code := ""
		if err != nil {
			code = err.Error()
		}
		if string(data) != tc.data || code != tc.code {
			t.Errorf("%s: %q, %q", tc.name, data, code)
		}
	}
}
