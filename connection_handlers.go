package asynqmon

import (
	"encoding/json"
	"net/http"
)

func newListConnectionsHandlerFunc(reg *connectionRegistry) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		list := reg.List()
		selected := reg.Default()
		payload := map[string]interface{}{"connections": list}
		if selected.Environment == "" {
			payload["default"] = selected.Name
		} else {
			payload["default_selection"] = selected
		}
		if err := json.NewEncoder(w).Encode(payload); err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
		}
	}
}
