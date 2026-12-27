package desktop

import (
	"context"
	"encoding/json"
	"errors"
)

// Problems asks every server in use what its monitoring found, and returns the `data` of
// `monitor status --json`. It is not an operation: the journal of Core keeps 200 of those, so a
// question every minute would push the changes that a person made out of the activity.
func Problems(ctx context.Context, cfg Config) (json.RawMessage, error) {
	return problemsAnswer(runCommand(ctx, cfg, "", "monitor", "status", "--json"))
}

func problemsAnswer(out string, err error) (json.RawMessage, error) {
	var answer struct {
		Data  json.RawMessage `json:"data"`
		Error *struct {
			Code string `json:"code"`
		} `json:"error"`
	}
	switch read := json.Unmarshal([]byte(out), &answer); {
	case read == nil && answer.Error != nil && answer.Error.Code != "":
		return nil, &CommandError{Code: answer.Error.Code}
	case err != nil:
		return nil, err
	case read != nil || len(answer.Data) == 0:
		return nil, errors.New("OPERATION_RESULT_UNAVAILABLE")
	}
	return answer.Data, nil
}
