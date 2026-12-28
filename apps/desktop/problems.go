package main

import (
	"context"
	"encoding/json"
	"errors"
	"sync"
	"time"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/services/notifications"

	"xraykeeper/internal/desktop"
)

// problemsLimit is a guess, the same as for one question about the monitoring of a server: Core gives each
// server 25 seconds and can ask them one after another.
const problemsLimit = 2 * time.Minute

// Problems returns what the monitoring of all servers in use found. It ends with Desk.
func (s *DeskService) Problems() (json.RawMessage, error) {
	if s.restoring.Load() {
		return nil, errors.New("WORKSPACE_BUSY")
	}
	ctx, cancel := context.WithTimeout(s.copyCtx, problemsLimit)
	defer cancel()
	return desktop.Problems(ctx, s.cfg)
}

// NotifyReady asks the system whether Desk may show notifications. The person answers once.
func (s *DeskService) NotifyReady() error {
	if service := s.notices.start(s.ctx); service != nil {
		_, _ = service.RequestNotificationAuthorization()
	}
	return nil
}

// Notify shows a notification of the system. The page chooses the words: they leave Desk, so they have
// no names of people and no addresses. It never fails: nobody can do anything about it.
func (s *DeskService) Notify(id, title, body string) error {
	service := s.notices.start(s.ctx)
	if service == nil {
		return nil
	}
	if allowed, err := service.CheckNotificationAuthorization(); err == nil && allowed {
		_ = service.SendNotification(notifications.NotificationOptions{ID: id, Title: title, Body: body})
	}
	return nil
}

// notices are the notifications of the system. They are only a help: where the system has none, or the
// person does not want them, Desk goes on without a word. This is not registered as a service of the
// framework, because Desk would not start then without a session bus or outside of an app bundle.
type notices struct {
	once    sync.Once
	service *notifications.NotificationService
}

// start returns nil where there are no notifications. A test has no notices.
func (n *notices) start(ctx context.Context) *notifications.NotificationService {
	if n == nil {
		return nil
	}
	n.once.Do(func() {
		if service := notifications.New(); service.ServiceStartup(ctx, application.ServiceOptions{}) == nil {
			n.service = service
		}
	})
	return n.service
}

func (n *notices) stop() {
	if n == nil {
		return
	}
	n.once.Do(func() {})
	if n.service != nil {
		_ = n.service.ServiceShutdown()
	}
}
