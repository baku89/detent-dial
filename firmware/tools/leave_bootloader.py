# PlatformIO: start the new firmware after an upload to the Detent Dial board.
# The running firmware is sent to the bootloader by a flag (RTC_CNTL_OPTION1_REG) that a reset
# leaves set, so the board would come back in the bootloader. Clear it, then reset.
Import("env")

env.Replace(UPLOADERFLAGS=["no_reset" if f == "hard_reset" else f for f in env["UPLOADERFLAGS"]])
env.AddPostAction(
    "upload",
    env.VerboseAction('"$PYTHONEXE" "$UPLOADER" --chip esp32s3 --port "$UPLOAD_PORT" write_mem 0x6000812C 0', "Starting the firmware"),
)
