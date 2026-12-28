DATA ?= $(abspath $(shell git rev-parse --git-common-dir)/../samples/ai)

zip: ## Pack the code and the synthetic pictures (never the real videos) for Google Colab
	rm -f $(DATA)/digichess-ai.zip
	cd .. && zip -qr $(DATA)/digichess-ai.zip model -x '*__pycache__*'
	cd $(DATA) && zip -qr -0 digichess-ai.zip synth
