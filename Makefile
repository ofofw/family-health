.PHONY: check
check:
	python3 tools/check_specs.py
	python3 -m unittest discover -s tools/tests -v
