//go:build !windows

package main

import "errors"

// No reader comes with the system here: the page uses the model (read.go).
func canRead(string) bool                           { return false }
func readLines(string, []inkLine) ([]string, error) { return nil, errors.New("no reader") }
