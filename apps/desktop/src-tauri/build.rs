fn main() {
    // Os comandos do app ganham permissões próprias (allow-procurar-tvs etc.), e só a janela
    // "tvs" recebe essas permissões (capabilities/tvs.json). O site na janela principal não.
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(&["procurar_tvs", "tv_no_endereco", "abrir_na_tv", "lgs_instaladas", "instalar_lg"])),
    )
    .expect("não foi possível preparar o app");
}
