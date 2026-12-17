use utoipa::OpenApi;

fn main() {
    let spec = mergemint_backend::openapi::ApiDoc::openapi();
    let json = spec
        .to_pretty_json()
        .expect("failed to serialize OpenAPI document to JSON");
    println!("{}", json);
}