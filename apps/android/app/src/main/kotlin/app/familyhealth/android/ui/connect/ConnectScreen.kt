package app.familyhealth.android.ui.connect

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp
import app.familyhealth.android.AppContainer
import app.familyhealth.android.ui.AppBarTitle
import app.familyhealth.android.R
import app.familyhealth.core.Session

/** 连接页：收集服务地址与凭证。凭证用 remember（不进保存的状态），避免被系统持久化；地址默认带出本次进程最近用过的。 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ConnectScreen(container: AppContainer, onConnected: () -> Unit) {
    var baseUrl by rememberSaveable { mutableStateOf(container.lastBaseUrl ?: container.defaultBaseUrl) }
    var token by remember { mutableStateOf("") }
    var showToken by rememberSaveable { mutableStateOf(false) }
    var baseUrlError by rememberSaveable { mutableStateOf(false) }
    var tokenError by rememberSaveable { mutableStateOf(false) }

    Scaffold(topBar = { TopAppBar(title = { AppBarTitle(stringResource(R.string.connect_title)) }) }) { padding ->
        Column(
            modifier = Modifier
                .padding(padding)
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(20.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text(
                stringResource(R.string.connect_hint),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            OutlinedTextField(
                value = baseUrl,
                onValueChange = { baseUrl = it; baseUrlError = false },
                label = { Text(stringResource(R.string.connect_base_url_label)) },
                isError = baseUrlError,
                supportingText = if (baseUrlError) {
                    { Text(stringResource(R.string.connect_base_url_invalid)) }
                } else {
                    null
                },
                singleLine = true,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri, autoCorrectEnabled = false),
                modifier = Modifier.fillMaxWidth(),
            )
            OutlinedTextField(
                value = token,
                onValueChange = { token = it; tokenError = false },
                label = { Text(stringResource(R.string.connect_token_label)) },
                isError = tokenError,
                supportingText = if (tokenError) {
                    { Text(stringResource(R.string.connect_token_invalid)) }
                } else {
                    null
                },
                singleLine = true,
                visualTransformation = if (showToken) VisualTransformation.None else PasswordVisualTransformation(),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, autoCorrectEnabled = false),
                keyboardActions = KeyboardActions(onDone = { }),
                trailingIcon = {
                    TextButton(onClick = { showToken = !showToken }) {
                        Text(stringResource(if (showToken) R.string.connect_hide_token else R.string.connect_show_token))
                    }
                },
                modifier = Modifier.fillMaxWidth(),
            )
            Button(
                onClick = {
                    val url = Session.parseBaseUrl(baseUrl)
                    baseUrlError = url == null
                    val credential = token.trim()
                    tokenError = Session.accessTokenViolation(credential) != null
                    if (url != null && !tokenError) {
                        container.lastBaseUrl = baseUrl
                        container.connect(Session(url, credential))
                        onConnected()
                    }
                },
                enabled = baseUrl.isNotBlank() && token.isNotBlank(),
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = 56.dp),
            ) {
                Text(stringResource(R.string.connect_action))
            }
        }
    }
}
