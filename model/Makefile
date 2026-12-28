SAMPLES ?= $(abspath $(shell git rev-parse --git-common-dir)/../samples)
OUT := $(SAMPLES)/colab

zip: ## Pack all that Google Colab needs: code and synthetic pictures, never the real videos
	mkdir -p $(OUT) && rm -f $(OUT)/digichess-ai.zip
	cp colab.ipynb $(OUT)/
	cd .. && zip -qr $(OUT)/part.zip model -x '*__pycache__*'
	cd $(SAMPLES)/ai && zip -qr -0 $(OUT)/part.zip synth/train synth/train.jsonl synth/val synth/val.jsonl
	mv $(OUT)/part.zip $(OUT)/digichess-ai.zip
