# OwnDesk Clip

Chrome / Edge · Manifest V3 · [中文使用说明](../docs/QUICKSTART.md#圈选交办)

1. Open your browser’s extensions manager, enable developer mode and choose **Load unpacked**. Select this directory, which contains the manifest. Sign in to your OwnDesk instance in the same browser profile.
2. On an HTTP or HTTPS page, click **OwnDesk Clip** or press **Alt+Shift+U**. Drag a box around the part of the viewport to share. Enter your OwnDesk HTTPS origin or loopback address, without a path. Choose **Annotate in OwnDesk**. If asked to sign in, return to the clip tab and repeat this step.
3. In OwnDesk, draw and label boxes, select the assistant and describe the request. **Assign marked image** sends the unmarked selection and its numbered copy. Reopen it through **Recent clips** to compare or revise.

The extension requests only activeTab and storage. The full screenshot is held locally; the selected region and page origin/path pass to the chosen tab. The extension remembers the destination origin. Close the clip tab after use.
