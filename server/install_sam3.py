"""Explicit local SAM 3 installer. Requires a preapproved Hugging Face account."""
import hashlib
import os
from install_extra import ROOT

REVISION = "3c879f39826c281e95690f02c7821c4de09afae7"


def install():
    # The system drive may not have room for the multi-GB transfer cache.
    os.environ.setdefault("HF_XET_CACHE",str(ROOT.parent/"xet-cache"))
    from huggingface_hub import HfApi, get_token, snapshot_download
    from huggingface_hub.errors import GatedRepoError, HfHubHTTPError
    if not get_token():
        raise SystemExit("Sign in with hf auth login after Meta approves access to facebook/sam3.")
    try:
        api=HfApi()
        api.auth_check("facebook/sam3",repo_type="model",token=True)
        info=api.model_info("facebook/sam3",revision=REVISION,files_metadata=True,token=True)
        weight=next(f for f in info.siblings if f.rfilename=="model.safetensors")
        final=ROOT/"sam3"
        if final.exists():
            raise SystemExit("An existing SAM 3 directory was preserved. Verify it before reinstalling.")
        target=ROOT/"sam3-pending"
        snapshot_download("facebook/sam3",revision=REVISION,token=True,local_dir=target,
                          allow_patterns=["*.json","*.txt","model.safetensors","LICENSE"])
        with (target/weight.rfilename).open("rb") as stream:
            digest=hashlib.file_digest(stream,"sha256").hexdigest()
        if digest!=weight.lfs.sha256:
            raise SystemExit("SAM 3 checksum mismatch")
        required=("config.json","processor_config.json","tokenizer.json")
        if not all((target/file).is_file() for file in required):
            raise SystemExit("Incomplete SAM 3 processor files")
        target.rename(final)
        print("Verified SAM 3 Transformers checkpoint.")
    except (GatedRepoError,HfHubHTTPError) as exc:
        raise SystemExit("Check your Hugging Face login and facebook/sam3 model access.") from exc


if __name__=="__main__":
    install()
