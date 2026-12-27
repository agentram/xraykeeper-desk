package main

import (
	"errors"

	"github.com/wailsapp/wails/v3/pkg/application"

	"xraykeeper/internal/desktop"
)

// ReleaseStatus tells what is known about a newer Desk. It asks nobody.
func (s *DeskService) ReleaseStatus() (desktop.ReleaseStatus, error) {
	if s.releases == nil {
		return desktop.ReleaseStatus{}, nil
	}
	return s.releases.Status(), nil
}

func (s *DeskService) ReleaseConfigure(on bool) error {
	if s.releases == nil {
		return errors.New("RELEASE_SETTINGS_NOT_SAVED")
	}
	return s.releases.Configure(on)
}

// ReleaseOpen shows the page of the newer release in the browser.
func (s *DeskService) ReleaseOpen() error {
	app := application.Get()
	if s.releases == nil || app == nil {
		return errors.New("BROWSER_UNAVAILABLE")
	}
	page := s.releases.Page()
	if page == "" || app.Browser.OpenURL(page) != nil {
		return errors.New("BROWSER_UNAVAILABLE")
	}
	return nil
}
