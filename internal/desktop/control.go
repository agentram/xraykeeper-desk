package desktop

import (
	"context"
	"errors"

	"xraykeeper/internal/app/dto"
	"xraykeeper/internal/machine/protocol"
	operations "xraykeeper/internal/operations/api"
)

func (w *Worker) Catalog(ctx context.Context) ([]operations.Action, error) {
	var v []operations.Action
	e := w.call(ctx, "operations.catalog", struct{}{}, &v)
	return v, e
}
func (w *Worker) OperationPlan(ctx context.Context, r operations.Request) (operations.Plan, error) {
	var v operations.Plan
	e := w.call(ctx, "operations.plan", r, &v)
	return v, e
}

// Review is a plan, or everything that is wrong with the list of people in the request.
type Review struct {
	Plan     *operations.Plan `json:"plan,omitempty"`
	Code     string           `json:"code,omitempty"`
	Problems []string         `json:"problems,omitempty"`
}

// OperationReview is OperationPlan that keeps the problems of a list apart from other failures.
func (w *Worker) OperationReview(ctx context.Context, r operations.Request) (Review, error) {
	plan, err := w.OperationPlan(ctx, r)
	var refusal *protocol.Error
	if errors.As(err, &refusal) && len(refusal.Details) > 0 {
		return Review{Code: refusal.Code, Problems: refusal.Details}, nil
	}
	if err != nil {
		return Review{}, err
	}
	return Review{Plan: &plan}, nil
}

// Groups lists the groups of people with their servers. The list of users says who is in them.
func (w *Worker) Groups(ctx context.Context) ([]dto.Group, error) {
	var v dto.GroupPage
	e := w.call(ctx, "groups.list", struct{}{}, &v)
	return v.Items, e
}
func (w *Worker) OperationStart(ctx context.Context, r operations.Start) (operations.Job, error) {
	var v operations.Job
	e := w.call(ctx, "operations.start", r, &v)
	return v, e
}
func (w *Worker) OperationList(ctx context.Context) ([]operations.Job, error) {
	var v []operations.Job
	e := w.call(ctx, "operations.list", struct{}{}, &v)
	return v, e
}
func (w *Worker) OperationResume(ctx context.Context, id string) (operations.Job, error) {
	var v operations.Job
	e := w.call(ctx, "operations.resume", map[string]string{"id": id}, &v)
	return v, e
}
func (w *Worker) OperationCancel(ctx context.Context, id string) error {
	return w.call(ctx, "operations.cancel", map[string]string{"id": id}, nil)
}
func (w *Worker) OperationResult(ctx context.Context, id string) (operations.Result, error) {
	var v operations.Result
	e := w.call(ctx, "operations.result", map[string]string{"id": id}, &v)
	return v, e
}

// InstallAccess sends the password to the worker once. Neither side saves it.
func (w *Worker) InstallAccess(ctx context.Context, r dto.AccessRequest) (dto.Access, error) {
	var v dto.Access
	e := w.call(ctx, "access.install", r, &v)
	return v, e
}
